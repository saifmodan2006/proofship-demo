import test from "node:test";
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { mkdtemp, readFile, writeFile, cp, rm, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import { execFile } from "node:child_process";
import { createServer } from "node:http";
import { runProject } from "./project.mjs";
import { combineEvidence } from "./combine.mjs";
import { combinedReport, reviewDecision } from "../src/release.ts";
import { recordingDraft, hasRecordingPlaceholder } from "../src/recorder.ts";
import { launchBrowser } from "./browser.mjs";
const exec = promisify(execFile);
const hash = (b) => createHash("sha256").update(b).digest("hex");
const plan = JSON.parse(
  await readFile("examples/offline-project/plan.json", "utf8"),
);
const candidate = "a".repeat(40);
const json = (p, v) => writeFile(p, JSON.stringify(v, null, 2));
async function fixture(t, commit = candidate) {
  const root = await mkdtemp(join(tmpdir(), "proofship-bridge-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const input = join(root, "input"),
    folder = join(root, "combined"),
    w = join(folder, "shipwitness");
  await cp("examples/offline-project", input, { recursive: true });
  await json(join(input, "plan.json"), { ...plan, candidateCommit: commit });
  const result = await runProject({
    folder: input,
    outputRoot: join(root, "runs"),
  });
  await mkdir(w, { recursive: true });
  await cp(result.output, join(folder, "proofship"), { recursive: true });
  await cp(join(input, "plan.json"), join(folder, "plan.json"));
  await json(join(folder, "review.json"), {
    candidateCommit: commit,
    requiredChecks: ["build", "test", "api"],
  });
  return { root, folder, w };
}
async function writeRun(w, run) {
  const bytes = JSON.stringify(run, null, 2);
  await writeFile(join(w, "run.json"), bytes);
  await writeFile(join(w, "run.sha256"), hash(bytes) + "\n");
}
test("combined evidence rejects forged decisions, tampered bytes and missing or mismatched checks", async (t) => {
  const { folder, w } = await fixture(t);
  const run = {
    schema: 2,
    version: "0.2.0",
    id: randomUUID(),
    commit: candidate,
    configHash: "b".repeat(64),
    planHash: "c".repeat(64),
    policy: { passed: true, unmet: [] },
    results: ["build", "test", "api"].map((id) => ({
      id,
      status: "passed",
      durationMs: 10,
      exitCode: 0,
      logs: "DO NOT EXPORT",
    })),
  };
  await writeRun(w, run);
  const report = await combineEvidence(folder);
  assert.equal(report.decision.status, "review-ready");
  assert.equal(report.proofship.verifiedScreenshots, 4);
  assert.ok(!JSON.stringify(report).includes("DO NOT EXPORT"));
  const changed = { ...run, commit: "d".repeat(40) };
  await writeRun(w, changed);
  const mismatch = await combineEvidence(folder);
  assert.equal(mismatch.decision.status, "blocked");
  assert.throws(() =>
    combinedReport.parse({
      ...mismatch,
      decision: { status: "review-ready", reasons: [] },
    }),
  );
  await writeRun(w, {
    ...run,
    results: run.results.filter((r) => r.id !== "api"),
  });
  assert.match(
    (await combineEvidence(folder)).decision.reasons.join(),
    /Required check not passed: api/,
  );
  await writeRun(w, {
    ...run,
    policy: { passed: false, unmet: ["api"] },
    results: run.results.map((r) =>
      r.id === "api" ? { ...r, status: "failed" } : r,
    ),
  });
  assert.equal((await combineEvidence(folder)).decision.status, "blocked");
  await writeRun(w, run);
  await writeFile(join(w, "run.sha256"), "0".repeat(64) + "\n");
  await assert.rejects(combineEvidence(folder), /integrity check failed/);
  await writeRun(w, run);
  const receipt = JSON.parse(
    await readFile(join(folder, "proofship/report.json"), "utf8"),
  );
  await writeFile(
    join(folder, "proofship", receipt.results[0].screenshot.file),
    "not a screenshot",
  );
  await assert.rejects(
    combineEvidence(folder),
    /Screenshot hash or format mismatch/,
  );
});
test("recorded control IDs become editable drafts, never a test pass", () => {
  const sample = {
    version: 1,
    source: "proofship-recorder",
    truncated: false,
    events: [
      { action: "input", target: "name" },
      { action: "click", target: "save" },
    ],
  };
  const draft = recordingDraft(plan, sample);
  assert.equal(draft.cases.at(-1).steps[0].value, "");
  assert.ok(hasRecordingPlaceholder(draft));
  assert.throws(() =>
    recordingDraft(plan, {
      ...sample,
      events: [{ action: "input", target: "name", value: "secret" }],
    }),
  );
});
test("recorder content script tracks trusted actions without recording typed values or duplicate IDs", async () => {
  const browser = await launchBrowser();
  try {
    const page = await browser.newPage();
    await page.setContent(
      '<input id="name"><input id="pwd" type="password"><button id="save">Save</button><button id="dup">A</button><button id="dup">B</button>',
    );
    await page.evaluate(() => {
      globalThis.chrome = {
        runtime: {
          onMessage: {
            addListener(fn) {
              globalThis.recorder = fn;
            },
          },
        },
      };
    });
    await page.addScriptTag({ path: "recorder-extension/content.js" });
    const message = (kind) =>
      page.evaluate(
        (kind) =>
          new Promise((resolve) =>
            globalThis.recorder({ kind }, null, resolve),
          ),
        kind,
      );
    await message("proofship:start");
    await page.locator("#name").fill("synthetic private value");
    await page.locator("#pwd").fill("synthetic password");
    await page.locator("#dup").first().click();
    await page.locator("#save").click();
    const response = await message("proofship:stop");
    assert.deepEqual(response.recording.events, [
      { action: "input", target: "name" },
      { action: "click", target: "save" },
    ]);
    assert.ok(!JSON.stringify(response).includes("synthetic"));
  } finally {
    await browser.close();
  }
});
test(
  "real ShipWitness v0.2.0 API/build/test run interoperates with ProofShip",
  { skip: !process.env.PROOFSHIP_SHIPWITNESS_CLI },
  async (t) => {
    const repo = await mkdtemp(join(tmpdir(), "shipwitness-real-"));
    t.after(() => rm(repo, { recursive: true, force: true }));
    let healthy = true;
    const api = createServer((_req, res) => {
      res.writeHead(healthy ? 200 : 500, {
        "Content-Type": "application/json",
      });
      res.end(JSON.stringify({ ok: healthy }));
    });
    await new Promise((ok) => api.listen(0, "127.0.0.1", ok));
    t.after(() => new Promise((ok) => api.close(ok)));
    await json(join(repo, "package.json"), {
      name: "proofship-fixture",
      version: "1.0.0",
      scripts: { build: "node --check test.mjs", test: "node --test test.mjs" },
    });
    await writeFile(
      join(repo, "test.mjs"),
      'import assert from "node:assert/strict"; import test from "node:test"; test("fixture",()=>assert.equal(2+2,4));',
    );
    await json(join(repo, "shipwitness.json"), {
      mandatory: ["build", "test", "api"],
      api: [
        {
          url: "http://127.0.0.1:" + api.address().port + "/health",
          status: 200,
          fields: { ok: "boolean" },
        },
      ],
    });
    const git = (...args) => exec("git", args, { cwd: repo });
    await git("init");
    await git("config", "user.email", "fixture@example.invalid");
    await git("config", "user.name", "Synthetic fixture");
    await git("add", ".");
    await git("commit", "-m", "Synthetic fixture");
    const commit = (await git("rev-parse", "HEAD")).stdout.trim();
    const { folder, w } = await fixture(t, commit);
    const cli = (...args) =>
      exec(
        process.execPath,
        [resolve(process.env.PROOFSHIP_SHIPWITNESS_CLI), ...args],
        { cwd: repo, timeout: 90000, maxBuffer: 4_000_000 },
      );
    await cli(
      "verify",
      "--plan",
      "--only",
      "build,test,api",
      "--allow-network",
    );
    const result = await cli(
      "verify",
      "--approve",
      "--allow-network",
      "--only",
      "build,test,api",
      "--ci",
    );
    console.log("Native ShipWitness:", result.stdout.slice(0, 2000));
    const native = JSON.parse(result.stdout);
    const id = native.id || native.runId || native.run?.id;
    assert.ok(id, "Native run ID is required");
    const nativePath = join(repo, ".shipwitness", id);
    await cp(nativePath, w, { recursive: true });
    const report = await combineEvidence(folder);
    assert.equal(report.decision.status, "review-ready");
    for (const id of ["build", "test", "api"])
      assert.equal(
        report.shipwitness.summary.results.find((r) => r.id === id)?.status,
        "passed",
      );
    healthy = false;
    let failed;
    try {
      await cli(
        "verify",
        "--approve",
        "--allow-network",
        "--only",
        "build,test,api",
        "--ci",
      );
      assert.fail("API failure should block native run");
    } catch (e) {
      if (!e.stdout) throw e;
      failed = JSON.parse(e.stdout);
    }
    const failId = failed.id || failed.runId || failed.run?.id;
    await cp(join(repo, ".shipwitness", failId), w, { recursive: true });
    const blocked = await combineEvidence(folder);
    assert.equal(blocked.decision.status, "blocked");
    assert.match(blocked.decision.reasons.join(), /api/);
  },
);
