import test from "node:test";
import assert from "node:assert/strict";
import { allowedChange, eligible } from "./presentation.mjs";
test("constrain presentation changes", () => {
  const a = "  font-size: 14px;";
  assert(allowedChange(a, "  font-size: 15px;"));
  for (const b of [
    a,
    "  font-size: 13px;",
    "  font-size: 17px;",
    "  font-size: 15px; display:none;",
    "  gap: 15px;",
    "  font-size: 15px;\n",
    "  font-size: 0px;",
  ])
    assert(!allowedChange(a, b));
  assert(
    !allowedChange((a + "\n").repeat(4), "  font-size: 15px;\n".repeat(4)),
  );
  assert(!allowedChange("  opacity: 1;", "  opacity: 0;"));
});
test("reject drafts, forks, stale or unverified work and changes under review", () => {
  const repo = { full_name: "saifmodan2006/proofship-demo" };
  const run = {
    head_branch: "cloud/low-risk-text",
    head_sha: "abc",
    path: ".github/workflows/pages.yml",
    event: "pull_request",
    conclusion: "success",
  };
  const p = {
    head: { repo, sha: "abc", ref: run.head_branch },
    base: { repo, ref: "main", sha: "base" },
    state: "open",
    draft: false,
    merged: false,
    user: { login: "saifmodan2006" },
    commits: 1,
    changed_files: 1,
    mergeable: true,
    mergeable_state: "clean",
    labels: [],
    requested_reviewers: [],
    requested_teams: [],
    comments: 0,
    review_comments: 0,
  };
  assert(eligible(p, run, "base"));
  for (const patch of [
    { draft: true },
    { head: { ...p.head, repo: null } },
    { user: { login: "other" } },
    { head: { ...p.head, sha: "changed" } },
    { commits: 2 },
    { changed_files: 2 },
    { mergeable_state: "blocked" },
    { comments: 1 },
    { labels: ["hold"] },
  ])
    assert(!eligible({ ...p, ...patch }, run, "base"));
  assert(!eligible(p, run, "stale"));
  assert(!eligible(p, { ...run, conclusion: "failure" }, "base"));
  assert(!eligible(p, { ...run, event: "push" }, "base"));
});
