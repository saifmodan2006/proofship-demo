import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
const endpoint = "/actions/workflows/454681778";
const repo = "saifmodan2006/proofship-demo";

export async function recover(api) {
  async function state() {
    const info = await api(endpoint);
    assert.equal(info.id, 454681778);
    assert.equal(info.path, ".github/workflows/watch.yml");
    return info.state;
  }
  const initial = await state();
  if (initial === "active") return "Already active. No changes.";
  if (initial !== "disabled_inactivity")
    return "Manual or unknown state. No changes.";
  // Recheck just before enabling. A changed state always stops recovery.
  assert.equal(await state(), "disabled_inactivity");
  await api(endpoint + "/enable", "PUT");
  assert.equal(await state(), "active");
  await api(endpoint + "/dispatches", "POST", { ref: "main" });
  return "Restored after inactivity and requested a fresh monitoring run.";
}
if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const {
    GITHUB_REPOSITORY,
    GITHUB_REF,
    GITHUB_SHA,
    GITHUB_EVENT_PATH,
    GITHUB_ACTOR,
    GH_TOKEN,
  } = process.env;
  const event = JSON.parse(readFileSync(GITHUB_EVENT_PATH));
  assert.equal(GITHUB_REPOSITORY, repo);
  assert.equal(GITHUB_ACTOR, "saifmodan2006");
  assert.equal(event.repository.private, false);
  assert(
    GITHUB_REF === "refs/heads/main" ||
      /^refs\/heads\/cloud\/recover-watch-[0-9]{8}$/.test(GITHUB_REF),
  );
  async function api(path, method = "GET", body) {
    const r = await fetch("https://api.github.com/repos/" + repo + path, {
      method,
      headers: {
        Authorization: "Bearer " + GH_TOKEN,
        "Content-Type": "application/json",
      },
      body: body && JSON.stringify(body),
      redirect: "error",
      signal: AbortSignal.timeout(15000),
    });
    assert(r.ok, "GitHub request failed: " + r.status);
    return r.status === 204 ? null : r.json();
  }
  assert.equal((await api("/git/ref/heads/main")).object.sha, GITHUB_SHA);
  console.log(await recover(api));
}
