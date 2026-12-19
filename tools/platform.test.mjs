import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtemp, readFile, writeFile, mkdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runLive, reviewedTarget } from "./live.mjs";
import { createTeamService } from "./team.mjs";
import { defaultProject, reportSchema } from "../src/project.ts";
import { readVerifiedSummary } from "./report-pr.mjs";
import { candidateCues } from "./video.mjs";
import { launchBrowser } from "./browser.mjs";

const listen = async (server) => {
  await new Promise((ok, bad) => {
    server.once("error", bad);
    server.listen(0, "127.0.0.1", ok);
  });
  return "http://127.0.0.1:" + server.address().port;
};
const close = (server) =>
  new Promise((ok) => {
    server.close(ok);
    server.closeAllConnections?.();
  });

test("reviewed staging targets reject credentials, cleartext remote URLs and query parameters", () => {
  assert.equal(
    reviewedTarget("http://127.0.0.1:8745/example"),
    "http://127.0.0.1:8745/example",
  );
  for (const url of [
    "http://example.com",
    "file:///tmp/index.html",
    "https://u:p@example.com",
    "https://example.com/?token=x",
    "https://example.com/#x",
  ])
    assert.throws(() => reviewedTarget(url));
});

test("live comparisons use fresh browser evidence; GET only, external origins and redirects blocked", async (t) => {
  const folder = await mkdtemp(join(tmpdir(), "proofship-live-"));
  t.after(() => rm(folder, { recursive: true, force: true }));
  let externalHits = 0,
    posts = 0;
  const outside = createServer((_req, res) => {
    externalHits++;
    res.end("outside");
  });
  const other = await listen(outside);
  t.after(() => close(outside));
  const server = createServer((req, res) => {
    if (req.method === "POST") {
      posts++;
      return res.end("written");
    }
    if (req.url === "/redirect") {
      res.writeHead(302, { Location: other + "/secret" });
      return res.end();
    }
    if (req.url === "/original" || req.url === "/patched") {
      const html = `<p id="status">${req.url === "/patched" ? "Ready" : "Broken"}</p><p id="guard">waiting</p><script>
      Promise.allSettled([fetch('/write',{method:'POST'}),fetch('${other}/secret'),fetch('/redirect')]).then(results=>{document.querySelector('#guard').textContent=results.every(r=>r.status==='rejected')?'Blocked':'Unexpected'});
      </script>`;
      res.writeHead(200, { "Content-Type": "text/html" });
      return res.end(html);
    }
    res.writeHead(404);
    res.end();
  });
  const base = await listen(server);
  t.after(() => close(server));
  const plan = {
    ...defaultProject,
    project: "Live fixture",
    cases: [
      {
        id: "REQ-01",
        title: "Ready state",
        steps: [{ action: "assertText", target: "status", expected: "Ready" }],
      },
      {
        id: "REQ-02",
        title: "Unsafe requests blocked",
        steps: [{ action: "assertText", target: "guard", expected: "Blocked" }],
      },
    ],
  };
  await writeFile(join(folder, "plan.json"), JSON.stringify(plan));
  await writeFile(
    join(folder, "targets.json"),
    JSON.stringify({
      original: base + "/original",
      patched: base + "/patched",
    }),
  );
  const { report, output } = await runLive({
    folder,
    outputRoot: join(folder, "runs"),
  });
  assert.equal(externalHits, 0);
  assert.equal(posts, 0);
  assert.deepEqual(
    report.comparisons.map((c) => c.status),
    ["fixed", "preserved"],
  );
  assert.equal(reportSchema.parse(report).passed, true);
  const summary = await readVerifiedSummary(output);
  assert.ok(summary.includes("REQ-01"));
  assert.ok(!summary.includes(base));
  assert.ok(!summary.includes("Unsafe requests blocked"));
  assert.throws(() => reportSchema.parse({ ...report, passed: false }));
  await writeFile(join(output, report.results[0].screenshot.file), "tampered");
  await assert.rejects(readVerifiedSummary(output), /digest/);
});

test("automatic video cue candidates are bounded and not claimed as utterance times", () => {
  assert.deepEqual(
    candidateCues(
      34,
      "silence_end: 6.3 | silence_end: 6.9 | silence_end: 20.8",
    ),
    [
      [0, ""],
      [6, ""],
      [20, ""],
    ],
  );
  assert.deepEqual(candidateCues(25, ""), [
    [0, ""],
    [10, ""],
    [20, ""],
  ]);
  assert.throws(() => candidateCues(121, ""));
});

test("loopback team service enforces setup, session, CSRF and project membership", async (t) => {
  const service = createTeamService({ setupToken: "private-setup-test-token" });
  const base = await listen(service.server);
  t.after(() => close(service.server));
  const call = async (
    path,
    method = "GET",
    data,
    cookie = "",
    origin = base,
  ) => {
    const res = await fetch(base + "/api/" + path, {
      method,
      headers: {
        Cookie: cookie,
        Origin: origin,
        ...(data ? { "Content-Type": "application/json" } : {}),
      },
      ...(data ? { body: JSON.stringify(data) } : {}),
    });
    return {
      status: res.status,
      data: await res.json(),
      cookie: res.headers.get("set-cookie")?.split(";")[0] || "",
    };
  };
  const p = "a-long-test-password";
  assert.equal((await call("projects")).status, 401);
  assert.equal(
    (
      await call("setup", "POST", {
        username: "admin",
        password: p,
        token: "wrong",
      })
    ).status,
    403,
  );
  assert.equal(
    (
      await call(
        "setup",
        "POST",
        { username: "admin", password: p, token: "private-setup-test-token" },
        "",
        "https://evil.invalid",
      )
    ).status,
    403,
  );
  const setup = await call("setup", "POST", {
    username: "admin",
    password: p,
    token: "private-setup-test-token",
  });
  assert.equal(setup.status, 201);
  const admin = setup.cookie;
  assert.ok(admin.startsWith("proofship_session="));
  assert.equal(
    (await call("session", "GET", undefined, admin)).data.user.username,
    "admin",
  );
  const invite = await call("invites", "POST", { username: "reviewer" }, admin);
  assert.equal(invite.status, 201);
  const registration = await call("register", "POST", {
    username: "reviewer",
    password: p,
    token: invite.data.token,
  });
  assert.equal(registration.status, 201);
  const viewer = registration.cookie;
  assert.equal(
    (
      await call("register", "POST", {
        username: "reviewer",
        password: p,
        token: invite.data.token,
      })
    ).status,
    403,
  );
  const create = await call(
    "projects",
    "POST",
    { plan: JSON.stringify(defaultProject) },
    admin,
  );
  assert.equal(create.status, 201);
  const id = create.data.id;
  assert.deepEqual(
    (await call("projects", "GET", undefined, viewer)).data.projects,
    [],
  );
  assert.equal(
    (
      await call(
        "projects/" + id,
        "PUT",
        { plan: JSON.stringify(defaultProject) },
        viewer,
      )
    ).status,
    404,
  );
  assert.equal(
    (
      await call(
        "projects/" + id + "/members",
        "POST",
        { username: "reviewer", role: "viewer" },
        admin,
      )
    ).status,
    200,
  );
  assert.equal(
    (await call("projects", "GET", undefined, viewer)).data.projects[0].role,
    "viewer",
  );
  assert.equal(
    (
      await call(
        "projects/" + id,
        "PUT",
        { plan: JSON.stringify(defaultProject) },
        viewer,
      )
    ).status,
    403,
  );
  assert.equal(
    (
      await call(
        "projects/" + id + "/members",
        "POST",
        { username: "reviewer", role: "editor" },
        admin,
      )
    ).status,
    200,
  );
  assert.equal(
    (
      await call(
        "projects/" + id,
        "PUT",
        {
          plan: JSON.stringify({
            ...defaultProject,
            project: "Edited by reviewer",
          }),
          revision: 1,
        },
        viewer,
      )
    ).status,
    200,
  );
  assert.equal(
    (
      await call(
        "projects/" + id,
        "PUT",
        { plan: JSON.stringify(defaultProject), revision: 1 },
        admin,
      )
    ).status,
    409,
  );
  assert.equal(
    (await call("projects", "GET", undefined, admin)).data.projects[0].revision,
    2,
  );
  assert.equal(
    (await call("projects/" + id, "DELETE", {}, viewer)).status,
    403,
  );
  assert.equal(
    (
      await call(
        "projects/" + id + "/members",
        "DELETE",
        { username: "reviewer" },
        admin,
      )
    ).status,
    200,
  );
  assert.equal(
    (await call("projects", "GET", undefined, viewer)).data.projects.length,
    0,
  );
  assert.equal((await call("logout", "POST", {}, admin)).status, 200);
  assert.equal((await call("projects", "GET", undefined, admin)).status, 401);
  assert.equal(
    (await call("login", "POST", { username: "admin", password: p })).status,
    200,
  );
});

test("local team browser UI creates a project after administrator setup", async (t) => {
  const svc = createTeamService({ setupToken: "browser-test-setup-token" });
  const base = await listen(svc.server);
  t.after(() => close(svc.server));
  const browser = await launchBrowser();
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.goto(base);
  await page.getByRole("button", { name: "Set up administrator" }).waitFor();
  await page.locator("#username").fill("operator");
  await page
    .getByLabel("Password", { exact: true })
    .fill("testing-passphrase-123");
  await page
    .getByLabel("Setup or invitation token")
    .fill("browser-test-setup-token");
  await page.getByRole("button", { name: "Set up administrator" }).click();
  await page.getByRole("heading", { name: "Signed in as operator" }).waitFor();
  await page.getByRole("button", { name: "New project" }).click();
  await page.getByLabel("Plan JSON").waitFor();
  assert.equal(
    JSON.parse(await page.getByLabel("Plan JSON").inputValue()).project,
    "New project",
  );
  const edited = JSON.parse(await page.getByLabel("Plan JSON").inputValue());
  edited.project = "Saved team project";
  await page.getByLabel("Plan JSON").fill(JSON.stringify(edited));
  await page.getByRole("button", { name: "Save plan" }).click();
  await page.getByText("Saved", { exact: true }).waitFor();
  await page.reload();
  await page.getByLabel("Plan JSON").waitFor();
  assert.equal(
    JSON.parse(await page.getByLabel("Plan JSON").inputValue()).project,
    "Saved team project",
  );
  await page.getByRole("button", { name: "Sign out" }).click();
  await page.getByRole("button", { name: "Sign in", exact: true }).waitFor();
});
