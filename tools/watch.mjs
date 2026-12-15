import { appendFileSync } from "node:fs";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";

const repo = "saifmodan2006/proofship-demo";
const base = "https://saifmodan2006.github.io/proofship-demo/";
const summary = (line) =>
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, line + "\n\n");
const api = async (path) => {
  const response = await fetch("https://api.github.com/repos/" + repo + path, {
    redirect: "error",
    signal: AbortSignal.timeout(15000),
    headers: { authorization: "Bearer " + process.env.GH_TOKEN },
  });
  assert(response.ok);
  return response.json();
};
async function check(label, task) {
  try {
    summary("**" + label + "** — " + (await task()));
  } catch {
    console.error(label + " failed");
    summary(
      "**" +
        label +
        "** — Could not verify. Investigate before relying on the result.",
    );
    process.exitCode = 1;
  }
}

summary(
  "# ProofShip · " +
    new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata" }) +
    " IST",
);
await check("Feedback", async () => {
  const since = new Date(Date.now() - 86400000).toISOString();
  const ids = [];
  for (let page = 1; page <= 10; page++) {
    const batch = await api(
      "/issues?state=all&sort=updated&direction=desc&since=" +
        since +
        "&per_page=100&page=" +
        page,
    );
    for (const i of batch)
      if (!i.pull_request && Number.isSafeInteger(i.number)) ids.push(i.number);
    if (batch.length < 100) break;
  }
  return ids.length
    ? "Issues updated in the last 24 hours (overlapping window) " +
        ids
          .map(
            (n) =>
              "[#" + n + "](https://github.com/" + repo + "/issues/" + n + ")",
          )
          .join(", ")
    : "No issues updated in the last 24 hours.";
});
await check("CI and deployed evidence", async () => {
  const { workflow_runs: runs } = await api(
    "/actions/workflows/pages.yml/runs?branch=main&status=completed&per_page=20",
  );
  const run = runs.find((r) => ["push", "workflow_dispatch"].includes(r.event));
  assert(run && Number.isSafeInteger(run.id));
  summary(
    "[Latest completed Pages run](https://github.com/" +
      repo +
      "/actions/runs/" +
      run.id +
      ")",
  );
  assert.equal(run.conclusion, "success");
  for (const prefix of ["", "studio-"]) {
    const response = await fetch(base + prefix + "evidence.json", {
      signal: AbortSignal.timeout(15000),
    });
    assert(response.ok);
    const doc = await response.json();
    assert.equal(String(doc.run), String(run.id));
    assert.equal(doc.commit, run.head_sha);
    assert.equal(doc.results.length, prefix ? 6 : 8);
    assert.equal(
      new Set(doc.results.map((r) => r.file)).size,
      doc.results.length,
    );
    if (prefix) assert.equal(doc.boundary.length, 8);
    await Promise.all(
      doc.results.map(async (r) => {
        assert(
          /^proof\/(studio-)?REQ-0[1-4]-(original|patched)\.png$/.test(r.file),
        );
        const image = await fetch(base + r.file, {
          redirect: "error",
          signal: AbortSignal.timeout(20000),
        });
        assert(image.ok);
        assert.equal(
          createHash("sha256")
            .update(new Uint8Array(await image.arrayBuffer()))
            .digest("hex"),
          r.sha256,
        );
      }),
    );
  }
  return "Both deployed manifests match the successful run. All 14 screenshot hashes verified.";
});
summary(
  "[X replies](https://x.com/modan_saif55342/status/2132720253801259427) require separate review. This job cannot access signed-in accounts.",
);
const ph = "https://www.producthunt.com/products/proofship-ai";
if (Date.now() >= Date.parse("2026-12-18T08:01:00Z")) {
  try {
    const res = await fetch(ph, { signal: AbortSignal.timeout(15000) });
    const html = await res.text();
    if (!res.ok || !/<title[^>]*>[^<]*ProofShip AI/i.test(html)) throw Error();
    summary(
      "[Product page](" +
        ph +
        ") responded with the expected title. Check the launch and contest badge separately.",
    );
  } catch {
    console.warn(
      "::warning::Public Product Hunt page could not be confirmed. Check manually.",
    );
    summary(
      "[Product page](" +
        ph +
        ") unconfirmed. Bot protection may prevent access. Check launch and competition status separately.",
    );
  }
} else summary("Public launch check starts December 18 at 1:31 PM IST.");
