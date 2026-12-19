import * as z from "zod";
import { projectPlan } from "../src/project.ts";
import { combinedReport } from "../src/release.ts";

// All IDs and roles are resolved server-side. The Worker never executes a test,
// accepts a destination URL, receives payment details, or exposes raw evidence.
const ID = /^[a-f0-9-]{36}$/;
const ACCOUNT = /^[1-9][0-9]{0,19}$/;
const TOKEN = /^[A-Za-z0-9_-]{43}$/;
const MAX_BODY = 1_400_000,
  MAX_PLAN = 32_000,
  MAX_WORKSPACES = 3,
  MAX_PROJECTS = 20,
  MAX_MEMBERS = 10;
const enc = new TextEncoder(),
  dec = new TextDecoder("utf-8", { fatal: true });
const b64 = (bytes) =>
  btoa(
    Array.from({ length: Math.ceil(bytes.length / 8192) }, (_, i) =>
      String.fromCharCode(...bytes.subarray(i * 8192, (i + 1) * 8192)),
    ).join(""),
  )
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
const unb64 = (s) =>
  Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) =>
    c.charCodeAt(0),
  );
const digest = async (s) =>
  b64(new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(s))));
const token = () => b64(crypto.getRandomValues(new Uint8Array(32)));
class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
const fail = (status, message) => {
  throw new HttpError(status, message);
};
const cookies = (req) =>
  Object.fromEntries(
    (req.headers.get("Cookie") || "")
      .split(";")
      .map((s) => s.trim().split(/=(.*)/s))
      .filter((a) => a.length >= 2)
      .map(([k, v]) => [k, v]),
  );
const cookie = (name, value, age, sameSite = "Strict") =>
  `__Host-${name}=${value}; Path=/; Secure; HttpOnly; SameSite=${sameSite}; Max-Age=${age}`;
const json = (data, status = 200) => Response.json(data, { status });
function redirect(location, setCookies = []) {
  const headers = new Headers({ Location: location });
  for (const c of setCookies) headers.append("Set-Cookie", c);
  return new Response(null, { status: 303, headers });
}
const config = (env) => {
  let origin;
  try {
    origin = new URL(env.APP_ORIGIN);
  } catch {
    fail(503, "Cloud preview is not configured");
  }
  if (
    origin.protocol !== "https:" ||
    origin.origin !== env.APP_ORIGIN ||
    !env.GITHUB_CLIENT_ID ||
    !env.GITHUB_CLIENT_SECRET ||
    !TOKEN.test(env.DATA_KEY || "") ||
    !TOKEN.test(env.RATE_KEY || "")
  )
    fail(503, "Cloud preview is not configured");
  const pilot = new Set(
    (env.PILOT_GITHUB_IDS || "")
      .split(",")
      .map((s) => s.trim())
      .filter((s) => ACCOUNT.test(s)),
  );
  if (!pilot.size || pilot.size > 50) fail(503, "Cloud preview is closed");
  return { origin: origin.origin, pilot };
};
const bind = (env, sql, ...args) => env.DB.prepare(sql).bind(...args);
const first = (env, sql, ...args) => bind(env, sql, ...args).first();
const all = async (env, sql, ...args) =>
  (await bind(env, sql, ...args).all()).results;
const write = (env, sql, ...args) => bind(env, sql, ...args).run();
const changes = (result) => Number(result.meta?.changes || 0);
async function body(req, schema, limit = MAX_BODY) {
  if (!/^application\/json(?:;|$)/i.test(req.headers.get("content-type") || ""))
    fail(415, "JSON required");
  if (Number(req.headers.get("content-length")) > limit)
    fail(413, "Request too large");
  const reader = req.body?.getReader();
  if (!reader) fail(400, "JSON required");
  const chunks = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > limit) {
        await reader.cancel();
        fail(413, "Request too large");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  try {
    return schema.parse(JSON.parse(dec.decode(bytes)));
  } catch {
    fail(400, "Invalid request");
  }
}
const name = z.string().trim().min(1).max(80);
const accountId = z.string().regex(ACCOUNT);
const plan = z
  .string()
  .max(MAX_PLAN)
  .superRefine((s, ctx) => {
    try {
      if (enc.encode(s).length > MAX_PLAN) throw Error();
      projectPlan.parse(JSON.parse(s));
    } catch {
      ctx.addIssue({
        code: "custom",
        message: "Invalid or oversized acceptance plan",
      });
    }
  });
const revision = z.number().int().min(1).max(2_147_483_646);
const backup = z.strictObject({
  version: z.literal(1),
  name,
  plans: z.array(plan).max(MAX_PROJECTS),
});
async function key(env) {
  return crypto.subtle.importKey("raw", unb64(env.DATA_KEY), "AES-GCM", false, [
    "encrypt",
    "decrypt",
  ]);
}
async function encrypt(env, workspace, id, value) {
  const iv = crypto.getRandomValues(new Uint8Array(12)),
    k = await key(env);
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt(
      {
        name: "AES-GCM",
        iv,
        additionalData: enc.encode("proofship:1:" + workspace + ":" + id),
      },
      k,
      enc.encode(value),
    ),
  );
  // Chunk base64 conversion to avoid excessive spread arguments.
  return "1." + b64(iv) + "." + b64(ciphertext);
}
async function decrypt(env, workspace, id, value) {
  const [v, iv, ct] = value.split(".");
  if (v !== "1") throw Error("Unknown ciphertext");
  return dec.decode(
    await crypto.subtle.decrypt(
      {
        name: "AES-GCM",
        iv: unb64(iv),
        additionalData: enc.encode("proofship:1:" + workspace + ":" + id),
      },
      await key(env),
      unb64(ct),
    ),
  );
}
async function auth(req, env, cfg) {
  const raw = cookies(req)["__Host-ps_session"];
  if (!TOKEN.test(raw || "")) return null;
  const u = await first(
    env,
    "SELECT a.id,a.login FROM sessions s JOIN accounts a ON a.id=s.account_id WHERE s.hash=? AND s.expires>?",
    await digest(raw),
    Date.now(),
  );
  return u && cfg.pilot.has(u.id) ? u : null;
}
async function rate(req, env) {
  const ip = req.headers.get("CF-Connecting-IP") || "unknown";
  const k = await crypto.subtle.importKey(
    "raw",
    unb64(env.RATE_KEY),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const bucket = Math.floor(Date.now() / 300000);
  const id = b64(
    new Uint8Array(
      await crypto.subtle.sign("HMAC", k, enc.encode(ip + ":" + bucket)),
    ),
  );
  const result = await first(
    env,
    "INSERT INTO login_limits(bucket,attempts,expires) VALUES(?,1,?) ON CONFLICT(bucket) DO UPDATE SET attempts=attempts+1 WHERE attempts<8 RETURNING attempts",
    id,
    (bucket + 2) * 300000,
  );
  if (!result) fail(429, "Too many sign-in attempts; wait five minutes");
}
async function limitWrites(env, user) {
  const bucket = Math.floor(Date.now() / 60000);
  const row = await first(
    env,
    "INSERT INTO write_limits(bucket,attempts,expires) VALUES(?,1,?) ON CONFLICT(bucket) DO UPDATE SET attempts=attempts+1 WHERE attempts<30 RETURNING attempts",
    user.id + ":" + bucket,
    (bucket + 2) * 60000,
  );
  if (!row) fail(429, "Too many changes. Wait a minute.");
}
async function oauthStart(req, env, cfg) {
  await rate(req, env);
  const state = token(),
    verifier = token();
  await write(
    env,
    "INSERT INTO oauth_states(hash,expires) VALUES(?,?)",
    await digest(state),
    Date.now() + 600000,
  );
  const url = new URL("https://github.com/login/oauth/authorize");
  for (const [k, v] of Object.entries({
    client_id: env.GITHUB_CLIENT_ID,
    redirect_uri: cfg.origin + "/auth/callback",
    state,
    code_challenge: await digest(verifier),
    code_challenge_method: "S256",
    allow_signup: "false",
  }))
    url.searchParams.set(k, v);
  return redirect(url.href, [
    cookie("ps_state", state, 600, "Lax"),
    cookie("ps_verifier", verifier, 600, "Lax"),
  ]);
}
async function oauthCallback(req, env, cfg, url, fetcher) {
  const jar = cookies(req),
    state = url.searchParams.get("state"),
    code = url.searchParams.get("code"),
    verifier = jar["__Host-ps_verifier"];
  const clear = [
    cookie("ps_state", "", 0, "Lax"),
    cookie("ps_verifier", "", 0, "Lax"),
  ];
  if (
    !TOKEN.test(state || "") ||
    state !== jar["__Host-ps_state"] ||
    !TOKEN.test(verifier || "") ||
    !code ||
    code.length > 200
  )
    return redirect("/?auth=failed", clear);
  // Consume state atomically before any provider request. Replays fail closed.
  if (
    !(await first(
      env,
      "DELETE FROM oauth_states WHERE hash=? AND expires>? RETURNING hash",
      await digest(state),
      Date.now(),
    ))
  )
    return redirect("/?auth=failed", clear);
  try {
    const grant = await fetcher("https://github.com/login/oauth/access_token", {
      method: "POST",
      redirect: "error",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        client_id: env.GITHUB_CLIENT_ID,
        client_secret: env.GITHUB_CLIENT_SECRET,
        code,
        code_verifier: verifier,
        redirect_uri: cfg.origin + "/auth/callback",
      }),
      signal: AbortSignal.timeout(8000),
    });
    if (!grant.ok) throw Error();
    const g = await grant.json();
    // A dedicated application requests no scopes. Reject overprivileged grants.
    if (
      typeof g.access_token !== "string" ||
      g.access_token.length > 500 ||
      (g.scope || "").trim() !== ""
    )
      throw Error();
    const identity = await fetcher("https://api.github.com/user", {
      redirect: "error",
      headers: {
        Authorization: "Bearer " + g.access_token,
        Accept: "application/vnd.github+json",
        "User-Agent": "ProofShip-pilot",
      },
      signal: AbortSignal.timeout(8000),
    });
    if (!identity.ok) throw Error();
    const i = await identity.json(),
      id = String(i.id);
    if (
      !Number.isSafeInteger(i.id) ||
      !ACCOUNT.test(id) ||
      typeof i.login !== "string" ||
      i.login.length > 80 ||
      !cfg.pilot.has(id)
    )
      return redirect("/?auth=invite", clear);
    const raw = token(),
      now = Date.now();
    await env.DB.batch([
      bind(
        env,
        "INSERT INTO accounts(id,login,created_at) VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET login=excluded.login",
        id,
        i.login,
        now,
      ),
      bind(
        env,
        "DELETE FROM sessions WHERE account_id=? AND expires<=?",
        id,
        now,
      ),
      bind(
        env,
        "DELETE FROM sessions WHERE account_id=? AND hash NOT IN (SELECT hash FROM sessions WHERE account_id=? ORDER BY expires DESC LIMIT 4)",
        id,
        id,
      ),
      bind(
        env,
        "INSERT INTO sessions(hash,account_id,expires) VALUES(?,?,?)",
        await digest(raw),
        id,
        now + 8 * 3600000,
      ),
    ]);
    // Provider access tokens are never persisted or returned.
    return redirect("/", [...clear, cookie("ps_session", raw, 28800)]);
  } catch {
    return redirect("/?auth=failed", clear);
  }
}
async function member(env, user, wid) {
  const row = await first(
    env,
    "SELECT w.id,w.name,w.owner_id,m.role FROM memberships m JOIN workspaces w ON w.id=m.workspace_id WHERE m.workspace_id=? AND m.account_id=?",
    wid,
    user.id,
  );
  if (!row) fail(404, "Workspace not found");
  return row;
}
const owner = (row) => {
  if (row.role !== "owner") fail(403, "Workspace owner required");
};
const editor = (row) => {
  if (row.role === "viewer") fail(403, "Editor required");
};
const event = (env, wid, uid, action, target) =>
  bind(
    env,
    "INSERT INTO events(workspace_id,actor,action,target,created_at) SELECT ?,?,?,?,? WHERE changes()>0",
    wid,
    uid,
    action,
    target,
    Date.now(),
  );
const memberCondition =
  "EXISTS(SELECT 1 FROM memberships WHERE workspace_id=? AND account_id=? AND role IN ('owner','editor'))";
async function createWorkspace(env, user, data) {
  const wid = crypto.randomUUID(),
    now = Date.now();
  if (
    (
      await first(
        env,
        "SELECT count(*) n FROM workspaces WHERE owner_id=?",
        user.id,
      )
    ).n >= MAX_WORKSPACES
  )
    fail(409, "Pilot workspace limit reached");
  const projectRows = await Promise.all(
    (data.plans || []).map(async (p) => {
      const id = crypto.randomUUID();
      return [id, wid, await encrypt(env, wid, id, p), now];
    }),
  );
  try {
    await env.DB.batch([
      bind(
        env,
        "INSERT INTO workspaces(id,name,owner_id,created_at) SELECT ?,?,?,? WHERE (SELECT count(*) FROM workspaces WHERE owner_id=?)<?",
        wid,
        data.name,
        user.id,
        now,
        user.id,
        MAX_WORKSPACES,
      ),
      bind(
        env,
        "INSERT INTO memberships(workspace_id,account_id,role) VALUES(?,?,'owner')",
        wid,
        user.id,
      ),
      ...projectRows.map((r) =>
        bind(
          env,
          "INSERT INTO projects(id,workspace_id,ciphertext,revision,updated_at) VALUES(?,?,?,1,?)",
          ...r,
        ),
      ),
      event(
        env,
        wid,
        user.id,
        data.plans ? "workspace.restore" : "workspace.create",
        wid,
      ),
    ]);
  } catch (error) {
    if (String(error?.message || "").includes("FOREIGN KEY constraint failed"))
      fail(409, "Workspace limit reached or access changed");
    throw error;
  }
  return json({ id: wid }, 201);
}
async function projects(env, wid) {
  const rows = await all(
    env,
    "SELECT id,ciphertext,revision,updated_at FROM projects WHERE workspace_id=? ORDER BY updated_at DESC,id LIMIT ?",
    wid,
    MAX_PROJECTS,
  );
  return Promise.all(
    rows.map(async ({ id, ciphertext, revision, updated_at }) => {
      const p = await decrypt(env, wid, id, ciphertext);
      return { id, name: JSON.parse(p).project, revision, updated_at };
    }),
  );
}
export function makeWorker(fetcher = fetch) {
  return {
    async fetch(req, env) {
      const requestId = crypto.randomUUID();
      let res;
      try {
        const cfg = config(env),
          url = new URL(req.url),
          path = url.pathname,
          m = req.method;
        if (url.origin !== cfg.origin) fail(403, "Invalid origin");
        if (!["GET", "POST", "PUT", "DELETE"].includes(m))
          fail(405, "Method not allowed");
        if (m !== "GET" && req.headers.get("Origin") !== cfg.origin)
          fail(403, "Invalid request origin");
        if (path === "/health" && m === "GET") {
          const schema = await first(
            env,
            "SELECT count(*) AS ready FROM sqlite_schema WHERE type='table' AND name IN ('accounts','sessions','oauth_states','login_limits','workspaces','memberships','projects','events','pilot_feedback','engineering_reports','write_limits')",
          );
          if (schema?.ready !== 11) fail(503, "Database migration required");
          res = json({ status: "ok", edition: "invite-only-pilot" });
        } else if (path === "/auth/start" && m === "POST")
          res = await oauthStart(req, env, cfg);
        else if (path === "/auth/callback" && m === "GET")
          res = await oauthCallback(req, env, cfg, url, fetcher);
        else if (
          ["/", "/cloud.js", "/cloud.css", "/backup.js"].includes(path) &&
          m === "GET"
        )
          res = await env.ASSETS.fetch(req);
        else {
          const user = await auth(req, env, cfg);
          if (path === "/api/session" && m === "GET")
            res = json({
              user,
              edition: "invite-only-pilot",
              billing: "disabled",
              limits: {
                workspaces: MAX_WORKSPACES,
                projects: MAX_PROJECTS,
                members: MAX_MEMBERS,
                planBytes: MAX_PLAN,
              },
            });
          else {
            if (!user) fail(401, "Sign in required");
            if (
              m !== "GET" &&
              ![
                "/api/logout",
                "/api/sessions/revoke",
                "/api/account/delete",
              ].includes(path)
            )
              await limitWrites(env, user);
            if (path === "/api/logout" && m === "POST") {
              await write(
                env,
                "DELETE FROM sessions WHERE hash=?",
                await digest(cookies(req)["__Host-ps_session"]),
              );
              res = redirect("/", [cookie("ps_session", "", 0)]);
            } else if (path === "/api/sessions/revoke" && m === "POST") {
              await write(
                env,
                "DELETE FROM sessions WHERE account_id=?",
                user.id,
              );
              res = redirect("/", [cookie("ps_session", "", 0)]);
            } else if (path === "/api/workspaces" && m === "GET")
              res = json({
                workspaces: await all(
                  env,
                  "SELECT w.id,w.name,m.role FROM memberships m JOIN workspaces w ON w.id=m.workspace_id WHERE m.account_id=? ORDER BY w.created_at LIMIT 50",
                  user.id,
                ),
              });
            else if (path === "/api/workspaces" && m === "POST")
              res = await createWorkspace(
                env,
                user,
                await body(req, z.strictObject({ name }), 1024),
              );
            else if (path === "/api/restore" && m === "POST")
              res = await createWorkspace(env, user, await body(req, backup));
            else if (path === "/api/feedback" && m === "DELETE") {
              await write(
                env,
                "DELETE FROM pilot_feedback WHERE account_id=?",
                user.id,
              );
              res = json({ ok: true });
            } else if (path === "/api/account/delete" && m === "POST") {
              await body(
                req,
                z.strictObject({
                  confirm: z.literal("delete-my-pilot-account"),
                }),
                1024,
              );
              const result = await write(
                env,
                "DELETE FROM accounts WHERE id=? AND NOT EXISTS(SELECT 1 FROM workspaces WHERE owner_id=?)",
                user.id,
                user.id,
              );
              if (!changes(result))
                fail(409, "Delete or export owned workspaces first");
              res = redirect("/", [cookie("ps_session", "", 0)]);
            } else if (path === "/api/feedback" && m === "POST") {
              const d = await body(
                req,
                z.strictObject({
                  consent: z.literal(true),
                  score: z.number().int().min(1).max(5),
                  outcome: z.enum([
                    "not-run",
                    "ran",
                    "found-defect",
                    "used-for-review",
                  ]),
                }),
                1024,
              );
              await write(
                env,
                "INSERT INTO pilot_feedback(account_id,score,outcome,updated_at) VALUES(?,?,?,?) ON CONFLICT(account_id) DO UPDATE SET score=excluded.score,outcome=excluded.outcome,updated_at=excluded.updated_at",
                user.id,
                d.score,
                d.outcome,
                Date.now(),
              );
              res = json({ ok: true });
            } else {
              const parts = path.split("/");
              if (
                parts[1] !== "api" ||
                parts[2] !== "workspaces" ||
                !ID.test(parts[3] || "") ||
                parts.length > 6
              )
                fail(404, "Not found");
              const wid = parts[3],
                row = await member(env, user, wid),
                resource = parts[4],
                id = parts[5];
              if (!resource && m === "GET")
                res = json({
                  workspace: row,
                  projects: await projects(env, wid),
                });
              else if (!resource && m === "DELETE") {
                owner(row);
                const result = await write(
                  env,
                  "DELETE FROM workspaces WHERE id=? AND owner_id=?",
                  wid,
                  user.id,
                );
                if (!changes(result)) fail(404, "Workspace not found");
                res = json({ ok: true });
              } else if (resource === "members" && !id && m === "GET") {
                owner(row);
                res = json({
                  members: await all(
                    env,
                    "SELECT a.id,a.login,m.role FROM memberships m JOIN accounts a ON a.id=m.account_id WHERE m.workspace_id=? ORDER BY m.role,a.login LIMIT 10",
                    wid,
                  ),
                });
              } else if (
                resource === "members" &&
                !id &&
                (m === "POST" || m === "DELETE")
              ) {
                owner(row);
                const d =
                  m === "POST"
                    ? await body(
                        req,
                        z.strictObject({
                          accountId,
                          role: z.enum(["editor", "viewer"]),
                        }),
                        1024,
                      )
                    : await body(req, z.strictObject({ accountId }), 1024);
                if (d.accountId === row.owner_id)
                  fail(400, "Cannot change the owner");
                let result;
                if (m === "POST") {
                  if (
                    !cfg.pilot.has(d.accountId) ||
                    !(await first(
                      env,
                      "SELECT id FROM accounts WHERE id=?",
                      d.accountId,
                    ))
                  )
                    fail(404, "Pilot account not found");
                  result = await env.DB.batch([
                    bind(
                      env,
                      "INSERT INTO memberships(workspace_id,account_id,role) SELECT ?,?,? WHERE EXISTS(SELECT 1 FROM workspaces WHERE id=? AND owner_id=?) AND ((SELECT count(*) FROM memberships WHERE workspace_id=?)<? OR EXISTS(SELECT 1 FROM memberships WHERE workspace_id=? AND account_id=?)) ON CONFLICT(workspace_id,account_id) DO UPDATE SET role=excluded.role WHERE memberships.role<>'owner'",
                      wid,
                      d.accountId,
                      d.role,
                      wid,
                      user.id,
                      wid,
                      MAX_MEMBERS,
                      wid,
                      d.accountId,
                    ),
                    event(env, wid, user.id, "membership.grant", d.accountId),
                  ]);
                } else
                  result = await env.DB.batch([
                    bind(
                      env,
                      "DELETE FROM memberships WHERE workspace_id=? AND account_id=? AND role<>'owner' AND EXISTS(SELECT 1 FROM workspaces WHERE id=? AND owner_id=?)",
                      wid,
                      d.accountId,
                      wid,
                      user.id,
                    ),
                    event(env, wid, user.id, "membership.revoke", d.accountId),
                  ]);
                if (!changes(result[0]))
                  fail(409, "Membership could not be changed");
                res = json({ ok: true });
              } else if (resource === "events" && !id && m === "GET") {
                owner(row);
                res = json({
                  events: await all(
                    env,
                    "SELECT actor,action,target,created_at FROM events WHERE workspace_id=? ORDER BY id DESC LIMIT 50",
                    wid,
                  ),
                });
              } else if (resource === "backup" && !id && m === "GET") {
                owner(row);
                const rows = await all(
                  env,
                  "SELECT id,ciphertext FROM projects WHERE workspace_id=? ORDER BY id LIMIT ?",
                  wid,
                  MAX_PROJECTS,
                );
                res = json({
                  version: 1,
                  name: row.name,
                  plans: await Promise.all(
                    rows.map((r) => decrypt(env, wid, r.id, r.ciphertext)),
                  ),
                });
              } else if (resource === "projects" && !id && m === "POST") {
                editor(row);
                const d = await body(
                    req,
                    z.strictObject({ plan }),
                    MAX_PLAN * 2 + 2000,
                  ),
                  pid = crypto.randomUUID();
                const ct = await encrypt(env, wid, pid, d.plan);
                const result = await env.DB.batch([
                  bind(
                    env,
                    "INSERT INTO projects(id,workspace_id,ciphertext,revision,updated_at) SELECT ?,?,?,1,? WHERE " +
                      memberCondition +
                      " AND (SELECT count(*) FROM projects WHERE workspace_id=?)<?",
                    pid,
                    wid,
                    ct,
                    Date.now(),
                    wid,
                    user.id,
                    wid,
                    MAX_PROJECTS,
                  ),
                  event(env, wid, user.id, "project.create", pid),
                ]);
                if (!changes(result[0]))
                  fail(409, "Project limit reached or access changed");
                res = json({ id: pid, revision: 1 }, 201);
              } else if (resource === "projects" && ID.test(id || "")) {
                if (m === "GET") {
                  const p = await first(
                    env,
                    "SELECT id,ciphertext,revision,updated_at FROM projects WHERE workspace_id=? AND id=?",
                    wid,
                    id,
                  );
                  if (!p) fail(404, "Project not found");
                  const receipt = await first(
                    env,
                    "SELECT ciphertext FROM engineering_reports WHERE project_id=? AND revision=?",
                    id,
                    p.revision,
                  );
                  res = json({
                    id: p.id,
                    plan: await decrypt(env, wid, p.id, p.ciphertext),
                    revision: p.revision,
                    updated_at: p.updated_at,
                    report: receipt
                      ? JSON.parse(
                          await decrypt(
                            env,
                            wid,
                            id + ":report",
                            receipt.ciphertext,
                          ),
                        )
                      : null,
                  });
                } else if (m === "POST") {
                  editor(row);
                  const d = await body(
                    req,
                    z.strictObject({ revision, report: combinedReport }),
                    180_000,
                  );
                  const p = await first(
                    env,
                    "SELECT ciphertext,revision FROM projects WHERE workspace_id=? AND id=?",
                    wid,
                    id,
                  );
                  if (!p || p.revision !== d.revision)
                    fail(409, "Project revision changed");
                  const text = await decrypt(env, wid, id, p.ciphertext),
                    parsed = projectPlan.parse(JSON.parse(text));
                  const hex = Array.from(
                    new Uint8Array(
                      await crypto.subtle.digest("SHA-256", enc.encode(text)),
                    ),
                    (b) => b.toString(16).padStart(2, "0"),
                  ).join("");
                  if (
                    d.report.proofship.planSHA256 !== hex ||
                    d.report.proofship.candidateCommit !==
                      (parsed.candidateCommit || null) ||
                    d.report.proofship.comparisons.length !==
                      parsed.cases.length ||
                    d.report.proofship.comparisons.some(
                      (c) => !parsed.cases.some((p) => p.id === c.id),
                    )
                  )
                    fail(400, "Report does not match this plan and candidate");
                  const ct = await encrypt(
                    env,
                    wid,
                    id + ":report",
                    JSON.stringify(d.report),
                  );
                  const result = await env.DB.batch([
                    bind(
                      env,
                      "INSERT INTO engineering_reports(project_id,revision,ciphertext,updated_at) SELECT id,revision,?,? FROM projects WHERE id=? AND workspace_id=? AND revision=? AND " +
                        memberCondition +
                        " ON CONFLICT(project_id) DO UPDATE SET revision=excluded.revision,ciphertext=excluded.ciphertext,updated_at=excluded.updated_at",
                      ct,
                      Date.now(),
                      id,
                      wid,
                      d.revision,
                      wid,
                      user.id,
                    ),
                    event(env, wid, user.id, "evidence.import", id),
                  ]);
                  if (!changes(result[0]))
                    fail(409, "Project or access changed");
                  res = json({ ok: true, decision: d.report.decision.status });
                } else if (m === "PUT") {
                  editor(row);
                  const d = await body(
                    req,
                    z.strictObject({ plan, revision }),
                    MAX_PLAN * 2 + 2000,
                  );
                  const ct = await encrypt(env, wid, id, d.plan);
                  const result = await env.DB.batch([
                    bind(
                      env,
                      "UPDATE projects SET ciphertext=?,revision=revision+1,updated_at=? WHERE id=? AND workspace_id=? AND revision=? AND " +
                        memberCondition,
                      ct,
                      Date.now(),
                      id,
                      wid,
                      d.revision,
                      wid,
                      user.id,
                    ),
                    event(env, wid, user.id, "project.update", id),
                  ]);
                  if (!changes(result[0]))
                    fail(
                      409,
                      "Revision changed, access changed, or project not found",
                    );
                  res = json({ revision: d.revision + 1 });
                } else if (m === "DELETE") {
                  owner(row);
                  const d = await body(req, z.strictObject({ revision }), 1024);
                  const result = await env.DB.batch([
                    bind(
                      env,
                      "DELETE FROM projects WHERE id=? AND workspace_id=? AND revision=? AND EXISTS(SELECT 1 FROM workspaces WHERE id=? AND owner_id=?)",
                      id,
                      wid,
                      d.revision,
                      wid,
                      user.id,
                    ),
                    event(env, wid, user.id, "project.delete", id),
                  ]);
                  if (!changes(result[0]))
                    fail(409, "Revision changed or project not found");
                  res = json({ ok: true });
                } else fail(405, "Method not allowed");
              } else fail(404, "Not found");
            }
          }
        }
      } catch (e) {
        const status = e instanceof HttpError ? e.status : 503;
        if (status >= 500)
          console.warn(
            JSON.stringify({ event: "request_failed", requestId, status }),
          );
        res = json(
          {
            error: e instanceof HttpError ? e.message : "Service unavailable",
            requestId,
          },
          status,
        );
      }
      const headers = new Headers(res.headers);
      for (const [k, v] of Object.entries({
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
        "Referrer-Policy": "no-referrer",
        "X-Frame-Options": "DENY",
        "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
        "Strict-Transport-Security": "max-age=31536000",
        "Content-Security-Policy":
          "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' blob:; base-uri 'none'; frame-ancestors 'none'; form-action 'self' https://github.com; object-src 'none'",
        "X-Request-ID": requestId,
      }))
        headers.set(k, v);
      return new Response(res.body, { status: res.status, headers });
    },
    async scheduled(_controller, env, ctx) {
      // Bounded retention without exposing identities, tokens or project contents.
      ctx.waitUntil(
        env.DB.batch([
          bind(env, "DELETE FROM sessions WHERE expires<=?", Date.now()),
          bind(env, "DELETE FROM oauth_states WHERE expires<=?", Date.now()),
          bind(env, "DELETE FROM login_limits WHERE expires<=?", Date.now()),
          bind(
            env,
            "DELETE FROM events WHERE created_at<?",
            Date.now() - 90 * 86400000,
          ),
          bind(env, "DELETE FROM write_limits WHERE expires<=?", Date.now()),
          bind(
            env,
            "DELETE FROM pilot_feedback WHERE updated_at<?",
            Date.now() - 90 * 86400000,
          ),
        ]),
      );
    },
  };
}
export default makeWorker();
