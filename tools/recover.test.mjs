import { test } from "node:test";
import assert from "node:assert/strict";
import { recover } from "./recover.mjs";
const endpoint = "/actions/workflows/454681778";
function mock(states, path = ".github/workflows/watch.yml") {
  const writes = [];
  return {
    writes,
    api: async (url, method, body) => {
      if (method) {
        writes.push([url, method, body]);
        return;
      }
      assert.equal(url, endpoint);
      return { state: states.shift(), id: 454681778, path };
    },
  };
}
test("only inactivity restores monitoring and dispatches on main", async () => {
  const m = mock(["disabled_inactivity", "disabled_inactivity", "active"]);
  await recover(m.api);
  assert.deepEqual(m.writes, [
    [endpoint + "/enable", "PUT", undefined],
    [endpoint + "/dispatches", "POST", { ref: "main" }],
  ]);
});
test("active, manually paused, deleted or unknown states stay untouched", async () => {
  for (const s of [
    "active",
    "disabled_manually",
    "disabled_fork",
    "deleted",
    undefined,
  ]) {
    const m = mock([s]);
    await recover(m.api);
    assert.deepEqual(m.writes, []);
  }
});
test("wrong workflow and changed state fail closed", async () => {
  for (const m of [
    mock(["disabled_inactivity"], "other.yml"),
    mock(["disabled_inactivity", "disabled_manually"]),
  ]) {
    await assert.rejects(recover(m.api));
    assert.deepEqual(m.writes, []);
  }
});
test("no dispatch when activation fails", async () => {
  const m = mock([
    "disabled_inactivity",
    "disabled_inactivity",
    "disabled_manually",
  ]);
  await assert.rejects(recover(m.api));
  assert.equal(m.writes.length, 1);
});
