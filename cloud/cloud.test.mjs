import test from "node:test";
import assert from "node:assert/strict";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";
import { build } from "esbuild";
import { readFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { randomBytes, createHash, randomUUID } from "node:crypto";
import { encryptBackup, decryptBackup } from "./public/backup.js";
import { reviewDecision } from "../src/release.ts";
import { launchBrowser } from "../tools/browser.mjs";
import axe from "axe-core";
process.env.CLOUDFLARE_CF_FETCH_ENABLED = "false";
const origin = "https://pilot.localhost",
  ids = ["101", "202", "303", "404"];
const hash = (s) => createHash("sha256").update(s).digest("hex");
const rawPlan = JSON.stringify(
  {
    version: 1,
    project: "Synthetic private plan",
    candidateCommit: "a".repeat(40),
    viewport: { width: 375, height: 690 },
    cases: [
      {
        id: "REQ-01",
        title: "Review sample",
        steps: [{ action: "assertVisible", target: "status", expected: true }],
      },
    ],
  },
  null,
  2,
);
const wrapper = `
import {makeWorker} from "./worker.mjs";
export default makeWorker(async (url,options)=>{
 if(url==="https://github.com/login/oauth/access_token"){
  const data=JSON.parse(options.body);
  if(!data.code_verifier||data.code_verifier.length!==43||data.redirect_uri!=="${origin}/auth/callback")return new Response(null,{status:400});
  return Response.json({access_token:"mock-"+data.code,scope:data.code==="scope"?"repo":""});
 }
 if(url==="https://api.github.com/user"){
  const code=options.headers.Authorization.replace("Bearer mock-","");
  const id={alice:101,bob:202,carol:303,dave:404,outsider:505}[code];
  return id?Response.json({id,login:code}):new Response(null,{status:401});
 }
 throw Error("Unexpected network request");
});
`;
function jar(res) {
  return res.headers
    .getSetCookie()
    .map((s) => s.split(";")[0])
    .filter((s) => !s.endsWith("="))
    .join("; ");
}
function session(res) {
  return res.headers
    .getSetCookie()
    .find((s) => s.startsWith("__Host-ps_session="))
    ?.split(";")[0];
}
test("real local Cloudflare Workers + D1 runtime: OAuth, tenant isolation, encrypted records, reports, recovery, quotas and pilot feedback", async (t) => {
  const folder = await mkdtemp(join(tmpdir(), "proofship-cloud-"));
  t.after(() => rm(folder, { recursive: true, force: true }));
  await build({
    stdin: {
      contents: wrapper,
      resolveDir: resolve("cloud"),
      sourcefile: "test-worker.mjs",
    },
    outfile: join(folder, "worker.mjs"),
    bundle: true,
    format: "esm",
    platform: "browser",
    target: "es2022",
  });
  const mf = new Miniflare(
    convertV4MiniflareOptions({
      name: "proofship-test",
      modules: true,
      rootPath: folder,
      scriptPath: join(folder, "worker.mjs"),
      compatibilityDate: "2026-12-16",
      bindings: {
        APP_ORIGIN: origin,
        GITHUB_CLIENT_ID: "test-client",
        GITHUB_CLIENT_SECRET: "test-only-secret",
        DATA_KEY: randomBytes(32).toString("base64url"),
        RATE_KEY: randomBytes(32).toString("base64url"),
        PILOT_GITHUB_IDS: ids.join(","),
      },
      d1Databases: { DB: randomUUID() },
      assets: {
        directory: resolve("cloud/public"),
        binding: "ASSETS",
        run_worker_first: true,
      },
      cf: false,
      enableDevRegistry: false,
      logRequests: false,
      telemetry: { enabled: false },
    }),
  );
  t.after(() => mf.dispose());
  const db = await mf.getD1Database("DB");
  const sql = await readFile("cloud/migrations/0001_initial.sql", "utf8");
  await db.batch(
    sql
      .split(";")
      .map((s) => s.trim())
      .filter((s) => s && !s.startsWith("PRAGMA"))
      .map((s) => db.prepare(s)),
  );
  const worker = await mf.getWorker("proofship-test");
  const call = (
    path,
    { method = "GET", cookie = "", data, requestOrigin = origin } = {},
  ) =>
    worker.fetch(origin + path, {
      method,
      redirect: "manual",
      headers: {
        ...(cookie ? { Cookie: cookie } : {}),
        ...(method !== "GET" ? { Origin: requestOrigin } : {}),
        ...(data !== undefined ? { "Content-Type": "application/json" } : {}),
        "CF-Connecting-IP": "192.0.2.10",
      },
      ...(data !== undefined ? { body: JSON.stringify(data) } : {}),
    });
  async function expect(path, status, options = {}) {
    const r = await call(path, options);
    assert.equal(r.status, status, await r.clone().text());
    return r;
  }
  const post = (cookie, data) => ({ method: "POST", cookie, data });
  const get = async (path, cookie) =>
    await (await expect(path, 200, { cookie })).json();
  async function login(code) {
    const r = await expect("/auth/start", 303, { method: "POST" });
    const u = new URL(r.headers.get("Location"));
    assert.equal(u.origin, "https://github.com");
    assert.equal(u.searchParams.get("code_challenge_method"), "S256");
    assert.equal(u.searchParams.has("scope"), false);
    const path =
      "/auth/callback?state=" + u.searchParams.get("state") + "&code=" + code;
    const response = await expect(path, 303, { cookie: jar(r) });
    return { response, path, cookie: jar(r), session: session(response) };
  }
  const h = await expect("/health", 200);
  assert.equal((await h.json()).status, "ok");
  assert.equal(h.headers.get("cache-control"), "no-store");
  assert.ok(
    (await expect("/", 200)).headers
      .get("content-security-policy")
      .includes("frame-ancestors 'none'"),
  );
  await expect("/backup.js", 200);
  await expect("/api/workspaces", 401);
  await expect("/auth/start", 403, {
    method: "POST",
    requestOrigin: "https://attacker.localhost",
  });
  const a = await login("alice"),
    b = await login("bob"),
    c = await login("carol"),
    d = await login("dave");
  assert.ok(a.session && b.session && c.session && d.session);
  for (const attr of ["Secure", "HttpOnly", "SameSite=Strict", "Path=/"])
    assert.ok(a.response.headers.getSetCookie().at(-1).includes(attr));
  const replay = await expect(a.path, 303, { cookie: a.cookie });
  assert.equal(replay.headers.get("Location"), "/?auth=failed");
  const outsider = await login("outsider");
  assert.equal(outsider.response.headers.get("Location"), "/?auth=invite");
  assert.equal(outsider.session, undefined);
  const scoped = await login("scope");
  assert.equal(scoped.response.headers.get("Location"), "/?auth=failed");
  const sessionRow = await db
    .prepare("SELECT hash FROM sessions WHERE account_id='101'")
    .first();
  assert.notEqual(sessionRow.hash, a.session.split("=")[1]);
  assert.equal((await get("/api/session", a.session)).user.id, "101");
  const create = await expect(
    "/api/workspaces",
    201,
    post(a.session, { name: "Synthetic A" }),
  );
  const wid = (await create.json()).id,
    w = "/api/workspaces/" + wid;
  const other = await expect(
    "/api/workspaces",
    201,
    post(d.session, { name: "Other tenant" }),
  );
  const otherId = (await other.json()).id;
  await expect(w, 404, { cookie: d.session });
  await expect("/api/workspaces/" + otherId, 404, { cookie: a.session });
  const p = await expect(
    w + "/projects",
    201,
    post(a.session, { plan: rawPlan }),
  );
  const pid = (await p.json()).id,
    project = w + "/projects/" + pid;
  const encrypted = await db
    .prepare("SELECT ciphertext FROM projects WHERE id=?")
    .bind(pid)
    .first();
  assert.ok(encrypted.ciphertext.startsWith("1."));
  assert.ok(!encrypted.ciphertext.includes("Synthetic private"));
  assert.equal((await get(project, a.session)).plan, rawPlan);
  await expect(project, 404, { cookie: d.session });
  await expect("/api/workspaces/" + otherId + "/projects/" + pid, 404, {
    cookie: d.session,
  });
  await expect(
    w + "/members",
    200,
    post(a.session, { accountId: "202", role: "viewer" }),
  );
  await expect(
    w + "/members",
    200,
    post(a.session, { accountId: "303", role: "editor" }),
  );
  assert.equal((await get(project, b.session)).plan, rawPlan);
  await expect(project, 403, {
    method: "PUT",
    cookie: b.session,
    data: { plan: rawPlan, revision: 1 },
  });
  await expect(w + "/backup", 403, { cookie: b.session });
  await expect(
    w + "/members",
    403,
    post(c.session, { accountId: "404", role: "editor" }),
  );
  await expect(
    w + "/members",
    400,
    post(a.session, { accountId: "101", role: "viewer" }),
  );
  await expect(project, 403, {
    method: "DELETE",
    cookie: c.session,
    data: { revision: 1 },
  });
  await expect(project, 403, {
    method: "PUT",
    cookie: c.session,
    requestOrigin: "https://attacker.localhost",
    data: { plan: rawPlan, revision: 1 },
  });
  const body = {
    version: 1,
    source: "proofship-shipwitness-combined",
    createdAt: new Date().toISOString(),
    review: { candidateCommit: "a".repeat(40), requiredChecks: ["api"] },
    proofship: {
      candidateCommit: "a".repeat(40),
      planSHA256: hash(rawPlan),
      reportSHA256: "b".repeat(64),
      comparisons: [{ id: "REQ-01", status: "preserved" }],
      passed: true,
      verifiedScreenshots: 2,
    },
    shipwitness: {
      summary: {
        schema: 2,
        version: "0.2.0",
        id: randomUUID(),
        commit: "a".repeat(40),
        configHash: "c".repeat(64),
        planHash: "d".repeat(64),
        policy: { passed: true, unmet: [] },
        results: [{ id: "api", status: "passed", durationMs: 1 }],
      },
      runSHA256: "e".repeat(64),
      verifiedScreenshots: 0,
    },
  };
  const report = { ...body, decision: reviewDecision(body) };
  await expect(project, 200, post(c.session, { revision: 1, report }));
  assert.equal(
    (await get(project, b.session)).report.decision.status,
    "review-ready",
  );
  await expect(
    project,
    400,
    post(c.session, {
      revision: 1,
      report: {
        ...report,
        proofship: { ...report.proofship, planSHA256: "f".repeat(64) },
      },
    }),
  );
  await expect(project, 403, post(b.session, { revision: 1, report }));
  await expect(project, 200, {
    method: "PUT",
    cookie: c.session,
    data: { plan: rawPlan, revision: 1 },
  });
  await expect(project, 409, {
    method: "PUT",
    cookie: c.session,
    data: { plan: rawPlan, revision: 1 },
  });
  assert.equal((await get(project, a.session)).report, null);
  await expect(w + "/members", 200, {
    method: "DELETE",
    cookie: a.session,
    data: { accountId: "303" },
  });
  await expect(project, 404, { cookie: c.session });
  const audit = await get(w + "/events", a.session);
  assert.ok(audit.events.some((e) => e.action === "membership.revoke"));
  assert.ok(!JSON.stringify(audit).includes("Synthetic private plan"));
  const exported = await get(w + "/backup", a.session);
  assert.deepEqual(exported.plans, [rawPlan]);
  const encryptedExport = await encryptBackup(
    exported,
    "Synthetic long passphrase",
  );
  assert.ok(
    !JSON.stringify(encryptedExport).includes("Synthetic private plan"),
  );
  await assert.rejects(
    decryptBackup(encryptedExport, "Wrong long passphrase"),
    /authentication failed/,
  );
  const restored = await decryptBackup(
    encryptedExport,
    "Synthetic long passphrase",
  );
  const restore = await expect("/api/restore", 201, post(a.session, restored));
  const rid = (await restore.json()).id;
  const restoredW = await get("/api/workspaces/" + rid, a.session);
  assert.equal(restoredW.projects.length, 1);
  assert.equal(
    (
      await get(
        "/api/workspaces/" + rid + "/projects/" + restoredW.projects[0].id,
        a.session,
      )
    ).plan,
    rawPlan,
  );
  await expect("/api/workspaces/" + rid, 404, { cookie: b.session });
  await expect(
    "/api/workspaces",
    201,
    post(a.session, { name: "Third workspace" }),
  );
  await expect(
    "/api/workspaces",
    409,
    post(a.session, { name: "Fourth workspace" }),
  );
  await expect(w + "/projects", 400, post(a.session, { plan: "not a plan" }));
  await expect(
    "/api/feedback",
    400,
    post(a.session, { consent: false, score: 5, outcome: "ran" }),
  );
  await expect(
    "/api/feedback",
    200,
    post(a.session, { consent: true, score: 5, outcome: "ran" }),
  );
  assert.equal(
    (await db.prepare("SELECT count(*) n FROM pilot_feedback").first()).n,
    1,
  );
  await expect("/api/sessions/revoke", 303, {
    method: "POST",
    cookie: b.session,
  });
  await expect(project, 401, { cookie: b.session });
  await expect(w, 200, { method: "DELETE", cookie: a.session, data: {} });
  assert.equal(
    (
      await db
        .prepare("SELECT count(*) n FROM projects WHERE workspace_id=?")
        .bind(wid)
        .first()
    ).n,
    0,
  );
  await expect(
    "/api/account/delete",
    409,
    post(a.session, { confirm: "delete-my-pilot-account" }),
  );
  await expect("/api/feedback", 200, {
    method: "DELETE",
    cookie: a.session,
    data: {},
  });
  assert.equal(
    (await db.prepare("SELECT count(*) n FROM pilot_feedback").first()).n,
    0,
  );
  await expect(
    "/api/account/delete",
    303,
    post(c.session, { confirm: "delete-my-pilot-account" }),
  );
  await expect("/api/workspaces", 401, { cookie: c.session });
  await t.test(
    "Browser UI creates, edits and exports a plan with responsive accessibility checks",
    async () => {
      const browser = await launchBrowser();
      try {
        const context = await browser.newContext({
          viewport: { width: 1280, height: 900 },
        });
        await context.addCookies([
          {
            name: "__Host-ps_session",
            value: d.session.split("=")[1],
            url: origin,
            secure: true,
            httpOnly: true,
            sameSite: "Strict",
          },
        ]);
        await context.route("**/*", async (route) => {
          const req = route.request(),
            u = new URL(req.url());
          if (u.origin !== origin) {
            await route.abort();
            return;
          }
          const r = await worker.fetch(u.href, {
            method: req.method(),
            headers: await req.allHeaders(),
            redirect: "manual",
            ...(req.postDataBuffer() ? { body: req.postDataBuffer() } : {}),
          });
          await route.fulfill({
            status: r.status,
            headers: Object.fromEntries(r.headers),
            body: Buffer.from(await r.arrayBuffer()),
          });
        });
        const page = await context.newPage();
        const errors = [];
        page.on("pageerror", (e) => errors.push(e.message));
        await page.goto(origin);
        await page.getByRole("heading", { name: "Your workspaces" }).waitFor();
        await page.getByLabel("Workspace name").fill("Browser pilot");
        await page.getByRole("button", { name: "Create workspace" }).click();
        await page
          .getByRole("heading", { name: "Browser pilot", exact: true })
          .waitFor();
        await page.getByRole("button", { name: "New project" }).click();
        await page.getByLabel("Acceptance plan JSON").waitFor();
        await page.getByLabel("Acceptance plan JSON").fill(rawPlan);
        await page.getByRole("button", { name: "Save revision" }).click();
        await page.getByText("Revision saved.", { exact: false }).waitFor();
        const [planFile] = await Promise.all([
          page.waitForEvent("download"),
          page.getByRole("button", { name: "Download plan" }).click(),
        ]);
        assert.equal(await readFile(await planFile.path(), "utf8"), rawPlan);
        for (const width of [1280, 375]) {
          await page.setViewportSize({ width, height: 900 });
          assert.ok(
            await page.evaluate(
              () => document.documentElement.scrollWidth <= innerWidth,
            ),
            "Responsive layout",
          );
          // App CSP intentionally rejects injected page script. Playwright evaluation runs the reviewed test harness.
          await page.evaluate(axe.source);
          const issues = await page.evaluate(async () =>
            (
              await window.axe.run(document, {
                runOnly: {
                  type: "tag",
                  values: ["wcag2a", "wcag2aa", "wcag21aa"],
                },
              })
            ).violations.map((v) => v.id),
          );
          assert.deepEqual(issues, []);
        }
        await page
          .getByText("Encrypted backup and recovery", { exact: true })
          .click();
        await page
          .getByLabel("New backup passphrase")
          .fill("Synthetic backup password");
        const [backupFile] = await Promise.all([
          page.waitForEvent("download"),
          page
            .getByRole("button", { name: "Download encrypted plan backup" })
            .click(),
        ]);
        const packet = JSON.parse(
          await readFile(await backupFile.path(), "utf8"),
        );
        assert.equal(
          (await decryptBackup(packet, "Synthetic backup password")).plans[0],
          rawPlan,
        );
        assert.deepEqual(errors, []);
        await context.close();
      } finally {
        await browser.close();
      }
    },
  );
  await t.test(
    "Quota enforcement and expired session fail closed",
    async () => {
      let limited = false;
      for (let i = 0; i < 40; i++) {
        const r = await call(
          "/api/feedback",
          post(d.session, { consent: true, score: 4, outcome: "ran" }),
        );
        if (r.status === 429) {
          limited = true;
          break;
        }
        assert.equal(r.status, 200);
      }
      assert.ok(
        limited,
        "Authenticated write quota must reject excessive requests",
      );
      let authLimited = false;
      for (let i = 0; i < 20; i++) {
        const r = await call("/auth/start", { method: "POST" });
        if (r.status === 429) {
          authLimited = true;
          break;
        }
        assert.equal(r.status, 303);
      }
      assert.ok(authLimited, "OAuth starts must be rate limited");
      await db
        .prepare("UPDATE sessions SET expires=0 WHERE account_id='404'")
        .run();
      await expect("/api/workspaces", 401, { cookie: d.session });
    },
  );
});
