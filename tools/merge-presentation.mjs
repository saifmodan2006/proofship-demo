import { readFileSync } from "node:fs";
import { allowedChange, eligible } from "./presentation.mjs";
const repo = "saifmodan2006/proofship-demo";
const run = JSON.parse(
  readFileSync(process.env.GITHUB_EVENT_PATH),
).workflow_run;
const main = process.env.GITHUB_SHA,
  head = run.head_sha;
function requireSafe(condition, reason) {
  if (!condition) {
    console.log("Manual review required: " + reason);
    process.exit(0);
  }
}
async function api(path, method = "GET", body) {
  const response = await fetch("https://api.github.com/repos/" + repo + path, {
    method,
    headers: {
      Authorization: "Bearer " + process.env.GH_TOKEN,
      "Content-Type": "application/json",
    },
    redirect: "error",
    signal: AbortSignal.timeout(20000),
    body: body && JSON.stringify(body),
  });
  if (!response.ok)
    throw Error("GitHub request failed: " + response.status + " " + path);
  if (response.status !== 204) return response.json();
}
requireSafe(
  process.env.GITHUB_REPOSITORY === repo &&
    /^[0-9a-f]{40}$/.test(head) &&
    Number.isSafeInteger(run.id),
  "event",
);
const prs = await api(
  "/pulls?state=open&base=main&head=" +
    encodeURIComponent("saifmodan2006:" + run.head_branch),
);
requireSafe(prs.length === 1, "unique PR");
const url = "/pulls/" + prs[0].number;
const pr = await api(url);
requireSafe(eligible(pr, run, main), "PR scope or base");
const commit = await api("/commits/" + head);
requireSafe(
  commit.parents.length === 1 &&
    commit.parents[0].sha === main &&
    commit.files.length === 1 &&
    commit.files[0].filename === "src/style.css" &&
    commit.files[0].status === "modified",
  "only one stylesheet",
);
const tree = await api("/git/trees/" + head + "?recursive=1");
const file = tree.tree.find((f) => f.path === "src/style.css");
requireSafe(
  !tree.truncated &&
    file?.mode === "100644" &&
    file.type === "blob" &&
    file.size < 100000,
  "regular CSS file",
);
const blob = await api("/git/blobs/" + file.sha);
const css = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(
  Buffer.from(blob.content, "base64"),
);
requireSafe(
  allowedChange(readFileSync("src/style.css", "utf8"), css),
  "CSS value restrictions",
);
const jobs = await api("/actions/runs/" + run.id + "/jobs?per_page=100");
requireSafe(
  jobs.total_count === 2 &&
    jobs.jobs.some(
      (j) =>
        j.name === "verify" &&
        j.conclusion === "success" &&
        ["npm run build", "npm run verify", "npm test", "npm run smoke"].every(
          (cmd) =>
            j.steps.some(
              (s) => s.name === "Run " + cmd && s.conclusion === "success",
            ),
        ),
    ) &&
    jobs.jobs.some((j) => j.name === "deploy" && j.conclusion === "skipped"),
  "required test suite",
);
const checks = await api("/commits/" + head + "/check-runs?per_page=100");
requireSafe(
  checks.total_count === checks.check_runs.length &&
    checks.check_runs.some(
      (c) =>
        c.name === "verify" &&
        c.conclusion === "success" &&
        c.details_url?.includes("/runs/" + run.id + "/"),
    ) &&
    checks.check_runs.every(
      (c) =>
        c.conclusion === "success" ||
        (c.name === "deploy" &&
          c.conclusion === "skipped" &&
          c.details_url?.includes("/runs/" + run.id + "/")),
    ),
  "all checks",
);
const status = await api("/commits/" + head + "/status");
requireSafe(
  status.total_count === 0 || status.state === "success",
  "external statuses",
);
requireSafe((await api(url + "/reviews")).length === 0, "review activity");
requireSafe(
  (await api("/git/ref/heads/main")).object.sha === main &&
    eligible(await api(url), run, main),
  "recheck",
);
const result = await api(url + "/merge", "PUT", {
  sha: head,
  merge_method: "squash",
  commit_title: "Refine demo presentation (#" + pr.number + ")",
});
if (!result.merged) throw Error("Merge did not complete");
console.log("Merged verified PR", pr.number, result.sha);
// A merge via GITHUB_TOKEN does not generate a push workflow.
await api("/actions/workflows/pages.yml/dispatches", "POST", { ref: "main" });
console.log("Requested fresh main verification and deployment");
