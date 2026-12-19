import { createServer } from "node:http";
import { DatabaseSync } from "node:sqlite";
import {
  randomBytes,
  createHash,
  scryptSync,
  timingSafeEqual,
} from "node:crypto";
import { mkdir, lstat, chmod, readFile } from "node:fs/promises";
import { resolve, join } from "node:path";
import { pathToFileURL } from "node:url";
import * as z from "zod";
import { projectPlan } from "../src/project.ts";

const sha = (s) => createHash("sha256").update(s).digest("hex");
const token = () => randomBytes(32).toString("base64url");
const username = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9][a-z0-9_.-]{2,39}$/);
const password = z.string().min(12).max(128);
const role = z.enum(["editor", "viewer"]);
const credentials = z.strictObject({ username, password });
const sessionLifetime = 8 * 3600_000;
class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
const reject = (status, message) => {
  throw new HttpError(status, message);
};
const secretHash = (password, salt) =>
  scryptSync(password, salt, 64).toString("hex");
const same = (a, b) =>
  typeof a === "string" &&
  typeof b === "string" &&
  Buffer.byteLength(a) === Buffer.byteLength(b) &&
  timingSafeEqual(Buffer.from(a), Buffer.from(b));

export function createTeamService({
  database = ":memory:",
  setupToken = token(),
} = {}) {
  const db = new DatabaseSync(database);
  db.exec(`PRAGMA foreign_keys=ON; PRAGMA busy_timeout=3000;
    CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY, username TEXT UNIQUE NOT NULL, salt TEXT NOT NULL, verifier TEXT NOT NULL, admin INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE IF NOT EXISTS sessions(hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS invites(hash TEXT PRIMARY KEY, username TEXT UNIQUE NOT NULL, expires INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS projects(id TEXT PRIMARY KEY, plan TEXT NOT NULL, updated_at INTEGER NOT NULL, revision INTEGER NOT NULL DEFAULT 1);
    CREATE TABLE IF NOT EXISTS members(project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, role TEXT NOT NULL CHECK(role IN ('owner','editor','viewer')), PRIMARY KEY(project_id,user_id));`);
  if (
    !db
      .prepare("PRAGMA table_info(projects)")
      .all()
      .some((c) => c.name === "revision")
  )
    db.exec(
      "ALTER TABLE projects ADD COLUMN revision INTEGER NOT NULL DEFAULT 1",
    );
  const count = () => db.prepare("SELECT count(*) AS n FROM users").get().n;
  const addUser = (name, pass, admin = 0) => {
    const salt = randomBytes(16).toString("hex");
    return Number(
      db
        .prepare(
          "INSERT INTO users(username,salt,verifier,admin) VALUES (?,?,?,?)",
        )
        .run(name, salt, secretHash(pass, salt), admin).lastInsertRowid,
    );
  };
  const requestTimes = [];
  function limit() {
    const now = Date.now();
    while (requestTimes.length && requestTimes[0] < now - 60_000)
      requestTimes.shift();
    if (requestTimes.length >= 12)
      reject(429, "Too many authentication attempts. Wait one minute.");
    requestTimes.push(now);
  }
  function logIn(uid, res) {
    const s = token(),
      hash = sha(s);
    db.prepare("DELETE FROM sessions WHERE expires<?").run(Date.now());
    db.prepare("INSERT INTO sessions VALUES(?,?,?)").run(
      hash,
      uid,
      Date.now() + sessionLifetime,
    );
    res.setHeader(
      "Set-Cookie",
      "proofship_session=" +
        s +
        "; HttpOnly; SameSite=Strict; Path=/; Max-Age=28800",
    );
  }
  function auth(req) {
    const s =
      (req.headers.cookie || "")
        .split(/;\s*/)
        .find((v) => v.startsWith("proofship_session="))
        ?.slice("proofship_session=".length) || "";
    if (!/^[A-Za-z0-9_-]{43}$/.test(s)) return null;
    return (
      db
        .prepare(
          "SELECT u.id,u.username,u.admin FROM sessions s JOIN users u ON s.user_id=u.id WHERE s.hash=? AND s.expires>?",
        )
        .get(sha(s), Date.now()) || null
    );
  }
  function membership(projectId, userId) {
    const m = db
      .prepare("SELECT role FROM members WHERE project_id=? AND user_id=?")
      .get(projectId, userId);
    if (!m) reject(404, "Project not found");
    return m.role;
  }
  const body = async (req) => {
    if (!(req.headers["content-type"] || "").startsWith("application/json"))
      reject(415, "JSON required");
    const chunks = [];
    let total = 0;
    for await (const part of req) {
      total += part.length;
      if (total > 120_000) reject(413, "Body too large");
      chunks.push(part);
    }
    try {
      return JSON.parse(Buffer.concat(chunks).toString("utf8"));
    } catch {
      reject(400, "Invalid JSON");
    }
  };
  const planBody = z
    .strictObject({ plan: z.string().max(100000) })
    .transform(({ plan }) => {
      try {
        projectPlan.parse(JSON.parse(plan));
        return plan;
      } catch {
        reject(400, "Invalid project plan");
      }
    });
  const respond = (res, data, status = 200) => {
    res.writeHead(status, {
      "Content-Type": "application/json; charset=utf-8",
    });
    res.end(JSON.stringify(data));
  };
  let server;
  async function handle(req, res) {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",
    );
    const origin = "http://127.0.0.1:" + server.address().port;
    try {
      if (req.headers.host !== "127.0.0.1:" + server.address().port)
        reject(403, "Invalid host");
      if (!["GET", "POST", "PUT", "DELETE"].includes(req.method))
        reject(405, "Method not allowed");
      if (req.method !== "GET" && req.headers.origin !== origin)
        reject(403, "Invalid origin");
      const url = new URL(req.url, origin),
        path = url.pathname;
      if (
        req.method === "GET" &&
        ["/", "/team.js", "/team.css"].includes(path)
      ) {
        const file = path === "/" ? "team.html" : path.slice(1),
          types = {
            "team.html": "text/html; charset=utf-8",
            "team.js": "text/javascript; charset=utf-8",
            "team.css": "text/css; charset=utf-8",
          };
        res.writeHead(200, { "Content-Type": types[file] });
        res.end(await readFile(new URL("./" + file, import.meta.url)));
        return;
      }
      const user = auth(req);
      if (req.method === "GET" && path === "/api/session")
        return respond(res, { user, setupRequired: count() === 0 });
      if (req.method === "POST" && path === "/api/setup") {
        limit();
        const d = credentials
          .extend({ token: z.string().max(100) })
          .parse(await body(req));
        if (count() || !same(setupToken, d.token))
          reject(403, "Setup unavailable");
        logIn(addUser(d.username, d.password, 1), res);
        return respond(res, { ok: true }, 201);
      }
      if (req.method === "POST" && path === "/api/login") {
        limit();
        const d = credentials.parse(await body(req));
        const u = db
          .prepare("SELECT * FROM users WHERE username=?")
          .get(d.username);
        const verifier = secretHash(
          d.password,
          u?.salt || "00000000000000000000000000000000",
        );
        if (!u || !same(verifier, u.verifier))
          reject(401, "Invalid credentials");
        logIn(u.id, res);
        return respond(res, { ok: true });
      }
      if (req.method === "POST" && path === "/api/register") {
        limit();
        const d = credentials
          .extend({ token: z.string().max(100) })
          .parse(await body(req));
        const invite = db
          .prepare("SELECT * FROM invites WHERE hash=? AND expires>?")
          .get(sha(d.token), Date.now());
        if (!invite || invite.username !== d.username)
          reject(403, "Invalid or expired invitation");
        db.exec("BEGIN IMMEDIATE");
        let uid;
        try {
          uid = addUser(d.username, d.password);
          db.prepare("DELETE FROM invites WHERE hash=?").run(invite.hash);
          db.exec("COMMIT");
        } catch (e) {
          db.exec("ROLLBACK");
          throw e;
        }
        logIn(uid, res);
        return respond(res, { ok: true }, 201);
      }
      if (!user) reject(401, "Sign in required");
      if (req.method === "POST" && path === "/api/logout") {
        const s =
          (req.headers.cookie || "")
            .split(/;\s*/)
            .find((v) => v.startsWith("proofship_session="))
            ?.slice("proofship_session=".length) || "";
        db.prepare("DELETE FROM sessions WHERE hash=?").run(sha(s));
        res.setHeader(
          "Set-Cookie",
          "proofship_session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0",
        );
        return respond(res, { ok: true });
      }
      if (req.method === "POST" && path === "/api/invites") {
        if (!user.admin) reject(403, "Administrator required");
        const d = z.strictObject({ username }).parse(await body(req));
        if (db.prepare("SELECT id FROM users WHERE username=?").get(d.username))
          reject(409, "Account already exists");
        const key = token();
        db.prepare("DELETE FROM invites WHERE username=? OR expires<?").run(
          d.username,
          Date.now(),
        );
        db.prepare("INSERT INTO invites VALUES(?,?,?)").run(
          sha(key),
          d.username,
          Date.now() + 900_000,
        );
        return respond(
          res,
          { username: d.username, token: key, expiresInSeconds: 900 },
          201,
        );
      }
      if (path === "/api/projects" && req.method === "GET")
        return respond(res, {
          projects: db
            .prepare(
              "SELECT p.id,p.plan,p.updated_at,p.revision,m.role FROM projects p JOIN members m ON p.id=m.project_id WHERE m.user_id=? ORDER BY p.updated_at DESC",
            )
            .all(user.id),
        });
      if (path === "/api/projects" && req.method === "POST") {
        const plan = planBody.parse(await body(req)),
          id = randomBytes(16).toString("hex");
        db.exec("BEGIN IMMEDIATE");
        try {
          db.prepare(
            "INSERT INTO projects(id,plan,updated_at) VALUES(?,?,?)",
          ).run(id, plan, Date.now());
          db.prepare("INSERT INTO members VALUES(?,?,?)").run(
            id,
            user.id,
            "owner",
          );
          db.exec("COMMIT");
        } catch (e) {
          db.exec("ROLLBACK");
          throw e;
        }
        return respond(res, { id }, 201);
      }
      const match = /^\/api\/projects\/([a-f0-9]{32})(\/members)?$/.exec(path);
      if (match) {
        const [, id, members] = match,
          access = membership(id, user.id);
        if (members && req.method === "GET") {
          if (access !== "owner") reject(403, "Project owner required");
          return respond(res, {
            members: db
              .prepare(
                "SELECT u.username,m.role FROM members m JOIN users u ON m.user_id=u.id WHERE m.project_id=?",
              )
              .all(id),
          });
        }
        if (members && req.method === "POST") {
          if (access !== "owner") reject(403, "Project owner required");
          const d = z.strictObject({ username, role }).parse(await body(req));
          const target = db
            .prepare("SELECT id FROM users WHERE username=?")
            .get(d.username);
          if (!target) reject(404, "Account not found");
          if (
            db
              .prepare(
                "SELECT role FROM members WHERE project_id=? AND user_id=?",
              )
              .get(id, target.id)?.role === "owner"
          )
            reject(409, "Cannot change owner role");
          db.prepare(
            "INSERT INTO members VALUES(?,?,?) ON CONFLICT(project_id,user_id) DO UPDATE SET role=excluded.role",
          ).run(id, target.id, d.role);
          return respond(res, { ok: true });
        }
        if (members && req.method === "DELETE") {
          if (access !== "owner") reject(403, "Project owner required");
          const d = z.strictObject({ username }).parse(await body(req));
          db.prepare(
            "DELETE FROM members WHERE project_id=? AND role!='owner' AND user_id=(SELECT id FROM users WHERE username=?)",
          ).run(id, d.username);
          return respond(res, { ok: true });
        }
        if (!members && req.method === "PUT") {
          if (access === "viewer") reject(403, "Read-only member");
          const d = z
            .strictObject({
              plan: z.string().max(100000),
              revision: z.number().int().positive(),
            })
            .parse(await body(req));
          const plan = planBody.parse({ plan: d.plan });
          if (membership(id, user.id) === "viewer")
            reject(403, "Read-only member");
          const updated = db
            .prepare(
              "UPDATE projects SET plan=?,updated_at=?,revision=revision+1 WHERE id=? AND revision=?",
            )
            .run(plan, Date.now(), id, d.revision);
          if (!updated.changes)
            reject(
              409,
              "Another member saved a newer revision. Download your draft, then reload before editing.",
            );
          return respond(res, { ok: true, revision: d.revision + 1 });
        }
        if (!members && req.method === "DELETE") {
          if (access !== "owner") reject(403, "Project owner required");
          db.prepare("DELETE FROM projects WHERE id=?").run(id);
          return respond(res, { ok: true });
        }
      }
      reject(404, "Not found");
    } catch (e) {
      if (!res.headersSent)
        respond(
          res,
          {
            error:
              e instanceof HttpError
                ? e.message
                : e instanceof z.ZodError
                  ? "Invalid input"
                  : "Request failed",
          },
          e instanceof HttpError
            ? e.status
            : e instanceof z.ZodError
              ? 400
              : 500,
        );
      else res.end();
    }
  }
  server = createServer(
    { requestTimeout: 15000, headersTimeout: 10000, maxHeaderSize: 8192 },
    (req, res) => void handle(req, res),
  );
  server.on("close", () => db.close());
  return { server, setupToken, setupRequired: count() === 0 };
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  if (process.env.CI) throw Error("Team service is for local operator use");
  await mkdir(".local", { recursive: true, mode: 0o700 });
  if (!(await lstat(".local")).isDirectory())
    throw Error("Invalid workspace directory");
  const dir = ".local/team";
  await mkdir(dir, { recursive: true, mode: 0o700 });
  if (!(await lstat(dir)).isDirectory()) throw Error("Invalid team directory");
  await chmod(dir, 0o700);
  const path = join(dir, "team.sqlite");
  try {
    if (!(await lstat(path)).isFile()) throw Error("Invalid team database");
  } catch (e) {
    if (e.code !== "ENOENT") throw e;
  }
  const svc = createTeamService({ database: path });
  await chmod(path, 0o600);
  const port = Number(process.env.PROOFSHIP_TEAM_PORT || 8745);
  if (!Number.isInteger(port) || port < 1024 || port > 65535)
    throw Error("Invalid local port");
  svc.server.listen(port, "127.0.0.1", () => {
    console.log("Local team workspace: http://127.0.0.1:" + port);
    if (svc.setupRequired)
      console.log("One-time setup token (keep private): " + svc.setupToken);
  });
}
