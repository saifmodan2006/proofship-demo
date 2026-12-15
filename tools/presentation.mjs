// Match the full old and new declarations. Never accept arbitrary CSS from a PR.
export function allowedChange(before, after) {
  const lines = before.split("\n"),
    next = after.split("\n");
  if (lines.length !== next.length) return false;
  let count = 0;
  const declaration =
    /^( +)(gap|padding|margin-bottom|font-size|border-radius): (\d{1,2})px;$/;
  for (let i = 0; i < lines.length; i++) {
    if (lines[i] === next[i]) continue;
    const a = lines[i].match(declaration),
      b = next[i].match(declaration);
    if (!a || !b || a[1] !== b[1] || a[2] !== b[2] || ++count > 3) return false;
    const n = Number(b[3]);
    if (n < 4 || n > 40 || Math.abs(n - Number(a[3])) > 2) return false;
    if (b[2] === "font-size" && (n < Number(a[3]) || n > 20)) return false;
  }
  return count > 0;
}
export function eligible(p, run, main) {
  const repo = "saifmodan2006/proofship-demo";
  return (
    p.state === "open" &&
    p.draft === false &&
    !p.merged &&
    p.user.login === "saifmodan2006" &&
    p.base.repo.full_name === repo &&
    p.head.repo?.full_name === repo &&
    p.base.ref === "main" &&
    p.base.sha === main &&
    p.head.sha === run.head_sha &&
    p.head.ref === run.head_branch &&
    /^cloud\/low-risk-[a-z0-9-]{1,55}$/.test(p.head.ref) &&
    p.commits === 1 &&
    p.changed_files === 1 &&
    p.mergeable === true &&
    p.mergeable_state === "clean" &&
    p.labels.length === 0 &&
    p.requested_reviewers.length === 0 &&
    p.requested_teams.length === 0 &&
    p.comments === 0 &&
    p.review_comments === 0 &&
    run.path === ".github/workflows/pages.yml" &&
    run.event === "pull_request" &&
    run.conclusion === "success"
  );
}
