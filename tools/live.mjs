import { createHash } from "node:crypto";
import { join } from "node:path";
import * as z from "zod";
import { projectPlan } from "../src/project.ts";
import { directory, regularFile, runComparison } from "./project.mjs";

// A target is operator-authored, never an AI proposal. This is not a remote scanning service.
export function reviewedTarget(value) {
  const u = new URL(value);
  if (u.username || u.password || u.hash || u.search || value.length > 2048)
    throw Error("Use a reviewed URL without credentials, query or fragment");
  if (
    u.protocol !== "https:" &&
    !(u.protocol === "http:" && u.hostname === "127.0.0.1")
  )
    throw Error("Use HTTPS or literal 127.0.0.1 for a local test application");
  return u.href;
}
export const targetsSchema = z.strictObject({
  original: z.string(),
  patched: z.string(),
});

export async function runLive({ folder, outputRoot }) {
  await directory(folder);
  const [raw, targetBytes] = await Promise.all([
    regularFile(join(folder, "plan.json"), 100_000),
    regularFile(join(folder, "targets.json"), 10_000),
  ]);
  const plan = projectPlan.parse(JSON.parse(raw.toString("utf8")));
  const target = targetsSchema.parse(JSON.parse(targetBytes.toString("utf8")));
  const inputs = {
    original: reviewedTarget(target.original),
    patched: reviewedTarget(target.patched),
  };
  if (inputs.original === inputs.patched)
    throw Error("Use distinct reviewed baseline and candidate URLs");
  return runComparison({
    plan,
    planSHA256: createHash("sha256").update(raw).digest("hex"),
    inputs,
    outputRoot,
    live: true,
  });
}

if (
  import.meta.url ===
  (await import("node:url")).pathToFileURL(process.argv[1] || "").href
) {
  try {
    if (
      process.env.CI ||
      process.argv.slice(2).join(" ") !== "--confirm-owned-staging"
    )
      throw Error(
        "Only run locally after reviewing plan.json and targets.json on systems you own or are explicitly authorized to test. Use --confirm-owned-staging",
      );
    await directory(".local", true);
    const { output, report } = await runLive({
      folder: ".local/live-project",
      outputRoot: ".local/project-runs",
    });
    console.log(report.comparisons);
    console.log("Local report:", join(output, "report.json"));
    if (!report.passed) process.exitCode = 1;
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
