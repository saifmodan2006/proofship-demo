import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createServer } from "node:http";
import {
  mkdtemp,
  readFile,
  writeFile,
  cp,
  rm,
  symlink,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { projectPlan, loadProject, runProject } from "./project.mjs";
import { readVerifiedSummary } from "./report-pr.mjs";
import { appendFile } from "node:fs/promises";

const sample = JSON.parse(
  await readFile("examples/offline-project/plan.json", "utf8"),
);
const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");

test("validates operator-reviewed project plans and rejects executable input", () => {
  assert.deepEqual(projectPlan.parse(sample), sample);
  const cases = sample.cases;
  for (const patch of [
    { url: "https://example.invalid" },
    { cases: [cases[0], cases[0]] },
    { cases: [{ ...cases[0], id: "../secret" }] },
    {
      cases: [{ ...cases[0], steps: [{ action: "eval", script: "alert(1)" }] }],
    },
    { cases: [{ ...cases[0], steps: [{ action: "click", target: "save" }] }] },
    {
      cases: [
        {
          ...cases[0],
          steps: [
            { action: "assertText", target: "#save, body", expected: "x" },
          ],
        },
      ],
    },
    {
      cases: [
        {
          ...cases[0],
          steps: [
            {
              action: "assertText",
              target: "save",
              expected: "x",
              passed: true,
            },
          ],
        },
      ],
    },
    { viewport: { width: 319, height: 700 } },
  ])
    assert.throws(() => projectPlan.parse({ ...sample, ...patch }));
});

test("rejects symlinked and oversized fixtures", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "proofship-project-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  await cp("examples/offline-project", dir, { recursive: true });
  await writeFile(join(dir, "original.html"), Buffer.alloc(1_000_001));
  await assert.rejects(loadProject(dir), /small regular file/);
  await rm(join(dir, "original.html"));
  if (process.platform !== "win32") {
    await symlink(join(dir, "patched.html"), join(dir, "original.html"));
    await assert.rejects(loadProject(dir), /small regular file/);
  }
});

test("captures fresh evidence for a defect and a preserved behavior", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "proofship-project-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const { output, report } = await runProject({
    folder: "examples/offline-project",
    outputRoot: dir,
  });
  assert.equal(report.passed, true);
  assert.equal(report.source, "local-custom-project");
  assert.deepEqual(
    report.comparisons.map((c) => c.status),
    ["fixed", "preserved"],
  );
  assert.equal(report.results.length, 4);
  assert.equal(
    report.planSHA256,
    digest(await readFile("examples/offline-project/plan.json")),
  );
  for (const result of report.results) {
    assert.equal(
      result.screenshot.sha256,
      digest(await readFile(join(output, result.screenshot.file))),
    );
    assert.ok(result.observations.length > 0);
  }
  assert.deepEqual(
    JSON.parse(await readFile(join(output, "report.json"), "utf8")),
    report,
  );
  const summary = await readVerifiedSummary(output);
  assert.match(summary, /REQ-01/);
  if (process.env.CI && process.env.GITHUB_STEP_SUMMARY)
    await appendFile(process.env.GITHUB_STEP_SUMMARY, summary);
});

test("regression and missing target cannot produce an overall pass", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "proofship-project-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const folder = join(dir, "input");
  await cp("examples/offline-project", folder, { recursive: true });
  await writeFile(
    join(folder, "original.html"),
    await readFile("examples/offline-project/patched.html"),
  );
  await writeFile(
    join(folder, "patched.html"),
    await readFile("examples/offline-project/original.html"),
  );
  const plan = {
    ...sample,
    cases: [
      sample.cases[0],
      {
        id: "REQ-03",
        title: "Missing target",
        steps: [
          { action: "click", target: "missing" },
          { action: "assertText", target: "status", expected: "Not saved" },
        ],
      },
    ],
  };
  await writeFile(join(folder, "plan.json"), JSON.stringify(plan));
  const { report } = await runProject({
    folder,
    outputRoot: join(dir, "runs"),
  });
  assert.equal(report.passed, false);
  assert.deepEqual(
    report.comparisons.map((c) => c.status),
    ["regression", "inconclusive"],
  );
});

test("offline contexts block HTTP requests and hidden text cannot pass", async (t) => {
  let requests = 0;
  const server = createServer((_req, res) => {
    requests++;
    res.end("external");
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const dir = await mkdtemp(join(tmpdir(), "proofship-project-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const folder = join(dir, "input");
  await cp("examples/offline-project", folder, { recursive: true });
  const html = `<p id="status">waiting</p><p hidden id="secret">success</p>
    <script>fetch("http://127.0.0.1:${server.address().port}/").then(
      () => document.querySelector("#status").textContent = "connected",
      () => document.querySelector("#status").textContent = "blocked"
    )</script>`;
  for (const build of ["original", "patched"])
    await writeFile(join(folder, build + ".html"), html);
  const plan = {
    ...sample,
    cases: [
      {
        id: "REQ-01",
        title: "Network blocked",
        steps: [
          { action: "assertText", target: "status", expected: "blocked" },
        ],
      },
      {
        id: "REQ-02",
        title: "Hidden status rejected",
        steps: [
          { action: "assertText", target: "secret", expected: "success" },
        ],
      },
    ],
  };
  await writeFile(join(folder, "plan.json"), JSON.stringify(plan));
  const { report } = await runProject({
    folder,
    outputRoot: join(dir, "runs"),
  });
  assert.equal(requests, 0);
  assert.equal(report.passed, false);
  assert.deepEqual(
    report.comparisons.map((c) => c.status),
    ["preserved", "still-failing"],
  );
});
