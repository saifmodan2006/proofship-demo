import test from "node:test";
import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { brief, plan, suggest } from "../src/contract.ts";
const document = suggest("7|Check coupon");
const first = document.requirements[0];
test("reject forged status, commands, timestamps and repeated IDs", () => {
  for (const patch of [
    { passed: true },
    { check: "shell" },
    { second: -1 },
    { quote: "" },
    { second: 1.5 },
  ])
    assert.throws(() =>
      brief.parse({ ...document, requirements: [{ ...first, ...patch }] }),
    );
  assert.throws(() =>
    brief.parse({ ...document, requirements: [first, first] }),
  );
});
test("only exact, non-inferred and in-scope checks compile", () => {
  assert.equal(plan(first).operation, "coupon");
  for (const patch of [
    { inferred: true },
    { scope: "New feature" },
    { criterion: "Do something else" },
  ])
    assert.equal(plan({ ...first, ...patch }).operation, "manual");
  assert.equal(
    suggest("0|A coupon\n1|A coupon").requirements[1].scope,
    "Duplicate request",
  );
});
test("MCP round trip with evidence and manual fallback", async () => {
  const c = new Client({ name: "proofship-test", version: "1" });
  await c.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: ["tools/mcp.mjs"],
    }),
  );
  try {
    const call = async (name, args = {}) => {
      const r = await c.callTool({ name, arguments: args });
      assert.ok(!r.isError, r.content[0].text);
      return JSON.parse(r.content[0].text);
    };
    assert.equal((await c.listTools()).tools.length, 8);
    const bridge = await call("get_combined_review_schema");
    assert.equal(bridge.requiresHumanReview, true);
    const schema = await call("get_project_plan_schema");
    const generic = await call("validate_project_plan", {
      document: schema.example,
    });
    assert.equal(generic.executed, false);
    assert.equal(generic.requiresHumanReview, true);
    const sample = (await call("get_contract")).example;
    const draft = await call("analyze_requirements", {
      project: "Demo",
      transcript: "7|Check coupon",
    });
    assert.equal(
      (await call("generate_acceptance_tests", { document: draft })).tests[0]
        .operation,
      "coupon",
    );
    for (const build of ["original", "patched"]) {
      const args = {
        id: sample.requirements[1].id,
        build,
        source: process.env.PUBLIC_SMOKE ? "published" : "local",
      };
      assert.equal(
        (await call("inspect_evidence", args)).result.passed,
        build === "patched",
      );
      assert.match(
        (await call("inspect_evidence", { ...args, id: "REQ-05" })).status,
        /Manual/,
      );
    }
  } finally {
    await c.close();
  }
});
import { compile } from "../src/approval.ts";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
test("plans require a current decision and reject inferred, modified and embedded commands", () => {
  const history = [
    { id: first.id, approved: true, at: "2026-12-14T09:00:00Z" },
  ];
  assert.equal(compile({ doc: document, history }).length, 1);
  assert.equal(compile({ doc: document, history: [] }).length, 0);
  assert.equal(
    compile({
      doc: document,
      history: [...history, { ...history[0], approved: false }],
    }).length,
    0,
  );
  for (const event of [
    { id: "REQ-99" },
    { script: "js" },
    { approved: "true" },
  ])
    assert.throws(() =>
      compile({ doc: document, history: [{ ...history[0], ...event }] }),
    );
  for (const patch of [
    { inferred: true },
    { criterion: "Run arbitrary code" },
    { scope: "Ambiguous requirement" },
  ])
    assert.equal(
      compile({
        doc: { ...document, requirements: [{ ...first, ...patch }] },
        history,
      }).length,
      0,
    );
});
test("recording hashes, timestamps and reviewed studio output match", () => {
  for (const name of ["studio-media", "studio-transcript", "brief-media"]) {
    const receipt = JSON.parse(readFileSync("public/" + name + ".json"));
    const source = name.split("-")[0];
    assert.equal(
      createHash("sha256")
        .update(readFileSync("public/" + source + ".mp4"))
        .digest("hex"),
      receipt.videoSHA256,
    );
    assert.ok(receipt.calls.includes("generate_acceptance_tests"));
    const parsed = brief.parse(receipt.output);
    if (name === "studio-media")
      assert.deepEqual(parsed, JSON.parse(readFileSync("public/studio.json")));
    parsed.requirements.forEach((item, i) => assert.equal(item.second, i * 7));
  }
});
