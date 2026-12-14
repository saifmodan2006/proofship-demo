import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { brief, checks, suggest, plan, origin } from "../src/contract.ts";
const server = new McpServer({ name: "proofship", version: "1.0.0" });
const txt = (data) => ({ type: "text", text: JSON.stringify(data, null, 2) });
const sample = brief.parse(
  JSON.parse(
    await readFile(new URL("../public/brief.json", import.meta.url), "utf8"),
  ),
);
function add(name, description, inputSchema, handler) {
  server.registerTool(
    name,
    {
      description,
      inputSchema,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        openWorldHint: name === "inspect_evidence",
      },
    },
    async (args) => {
      try {
        return { content: await handler(args) };
      } catch {
        return {
          isError: true,
          content: [
            txt({
              error:
                "Invalid input or unavailable evidence. Never infer a pass.",
            }),
          ],
        };
      }
    },
  );
}
add(
  "get_contract",
  "Get import schema, fixed assertion catalog and synthetic example.",
  {},
  async () => [txt({ schema: z.toJSONSchema(brief), checks, example: sample })],
);
add(
  "analyze_requirements",
  "Draft editable proposals from seconds|quote lines using simple rules. Compare each source and correct errors. No model calls.",
  {
    transcript: z.string().max(30000),
    project: z.string().trim().min(1).max(80),
  },
  async ({ project, transcript }) => [txt({ ...suggest(transcript), project })],
);
add(
  "generate_acceptance_tests",
  "Validate an agent-authored brief and compile fixed sandbox operations for human approval. No execution.",
  { document: brief },
  async ({ document }) => [
    txt({ document, tests: document.requirements.map(plan) }),
  ],
);
add(
  "inspect_evidence",
  "Read only the published synthetic demo or local build. Verify screenshot digest before returning observations and image.",
  {
    id: z.enum(sample.requirements.map((r) => r.id)),
    build: z.enum(["original", "patched"]),
    source: z.enum(["published", "local"]),
  },
  async ({ id, build, source }) => {
    const get = async (path) => {
      if (source === "local")
        return readFile(new URL("../dist/" + path, import.meta.url));
      const response = await fetch(origin + path, {
        redirect: "error",
        signal: AbortSignal.timeout(10000),
      });
      if (!response.ok) throw Error();
      return Buffer.from(await response.arrayBuffer());
    };
    const manifest = JSON.parse((await get("evidence.json")).toString());
    const r = manifest.results.find((v) => v.id === id && v.build === build);
    const item = sample.requirements.find((v) => v.id === id);
    if (item.check === "manual")
      return [txt({ item, status: "Manual review required" })];
    if (
      !r ||
      r.file !== "proof/" + id + "-" + build + ".png" ||
      typeof r.passed !== "boolean"
    )
      throw Error();
    const image = await get(r.file);
    if (createHash("sha256").update(image).digest("hex") !== r.sha256)
      throw Error();
    return [
      txt({
        scope: "Synthetic Fieldwork only",
        commit: manifest.commit,
        run: manifest.run,
        item,
        result: r,
      }),
      { type: "image", mimeType: "image/png", data: image.toString("base64") },
    ];
  },
);
await server.connect(new StdioServerTransport());
