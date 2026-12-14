import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import { brief, plan } from "../src/contract.ts";
const read = (name) =>
  JSON.parse(readFileSync(new URL(name, import.meta.url), "utf8"));
const labels = read("labels.json");
assert.equal(labels.length, 5);
const seen = new Set();
for (const mode of ["transcript", "media"]) {
  let hits = 0,
    elapsed = 0,
    checks = 0,
    unresolved = 0;
  for (const [i, [quote, expected]] of labels.entries()) {
    const r = read("case" + i + "-" + mode + ".json");
    const sha = createHash("sha256")
      .update(readFileSync(new URL("case" + i + ".mp4", import.meta.url)))
      .digest("hex");
    if (mode === "media") seen.add(sha);
    assert.equal(r.mode, mode);
    assert.equal(r.model, "gpt-6.3-astra");
    assert.equal(r.videoSHA256, sha);
    assert.deepEqual(r.frameTimes, mode === "media" ? [1] : []);
    for (const name of ["get_contract", "generate_acceptance_tests"])
      assert.ok(r.calls.includes(name));
    const doc = brief.parse(r.output);
    assert.equal(doc.requirements.length, 1);
    const item = doc.requirements[0];
    assert.equal(item.second, 0);
    assert.equal(item.quote, quote);
    const operation = plan(item).operation;
    if (operation === expected) hits++;
    if (operation === expected && expected !== "manual") checks++;
    if (operation === "manual") unresolved++;
    elapsed += r.elapsedMs;
    console.log(mode, i, expected, operation);
  }
  console.log({ mode, hits, checks, unresolved, meanSeconds: elapsed / 5000 });
}
assert.equal(seen.size, 5);
