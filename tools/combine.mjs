import { createHash } from "node:crypto";
import { join, resolve } from "node:path";
import { writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import * as z from "zod";
import { projectPlan, reportSchema, checkPlan } from "../src/project.ts";
import {
  witnessShare,
  releaseReview,
  combinedReport,
  reviewDecision,
} from "../src/release.ts";
import { regularFile, directory } from "./project.mjs";
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
const evidenceName = z.string().regex(/^[a-z][a-z0-9-]{0,63}\.png$/);
const sha = z.string().regex(/^[a-f0-9]{64}$/);
const rawRun = z.object({
  schema: z.literal(2),
  version: z.literal("0.2.0"),
  id: z.uuidv4(),
  commit: z.string().nullable(),
  configHash: sha,
  planHash: sha,
  policy: z.object({
    passed: z.boolean(),
    unmet: z.array(z.string()).max(100),
  }),
  results: z
    .array(
      z.object({
        id: z.string(),
        status: z.enum(["passed", "failed", "skipped", "error", "timeout"]),
        durationMs: z.number(),
        exitCode: z.number().optional(),
        evidence: z.array(evidenceName).max(100).optional(),
        evidenceHashes: z.record(evidenceName, sha).optional(),
      }),
    )
    .min(1)
    .max(100),
});
async function jsonFile(folder, name, limit) {
  const raw = await regularFile(join(folder, name), limit);
  return { raw, data: JSON.parse(raw.toString("utf8")) };
}
async function checkPNG(path, expected, limit) {
  const bytes = await regularFile(path, limit);
  if (
    bytes.subarray(0, 8).toString("hex") !== "89504e470d0a1a0a" ||
    hash(bytes) !== expected
  )
    throw Error("Screenshot hash or format mismatch: " + path);
}
export async function combineEvidence(folder) {
  await directory(folder);
  const proofFolder = join(folder, "proofship"),
    witnessFolder = join(folder, "shipwitness");
  await directory(proofFolder);
  await directory(witnessFolder);
  await directory(join(proofFolder, "screenshots"));
  const { data: reviewData } = await jsonFile(folder, "review.json", 100000);
  const review = releaseReview.parse(reviewData);
  const { raw: planBytes, data: planData } = await jsonFile(
      folder,
      "plan.json",
      100000,
    ),
    plan = projectPlan.parse(planData);
  const { raw: reportBytes, data: reportData } = await jsonFile(
      proofFolder,
      "report.json",
      1_000_000,
    ),
    report = reportSchema.parse(reportData);
  if (hash(planBytes) !== report.planSHA256)
    throw Error("Acceptance plan SHA-256 mismatch.");
  checkPlan(report, plan);
  let proofCount = 0;
  for (const r of report.results)
    if (r.screenshot) {
      await checkPNG(
        join(proofFolder, r.screenshot.file),
        r.screenshot.sha256,
        4_000_000,
      );
      proofCount++;
    }
  const { raw: runBytes, data: runData } = await jsonFile(
    witnessFolder,
    "run.json",
    4_000_000,
  );
  const checksum = (
    await regularFile(join(witnessFolder, "run.sha256"), 128)
  ).toString("ascii");
  if (checksum !== hash(runBytes) + "\n")
    throw Error("ShipWitness run integrity check failed.");
  const run = rawRun.parse(runData),
    seen = new Map();
  for (const r of run.results) {
    const listed = r.evidence || [],
      hashes = r.evidenceHashes || {};
    if (
      Object.keys(hashes).length !== listed.length ||
      new Set(listed).size !== listed.length
    )
      throw Error("ShipWitness evidence manifest inconsistent.");
    for (const file of listed) {
      const expected = hashes[file];
      if (!expected || (seen.has(file) && seen.get(file) !== expected))
        throw Error("ShipWitness evidence manifest inconsistent.");
      await checkPNG(join(witnessFolder, file), expected, 10_000_000);
      seen.set(file, expected);
    }
  }
  // Strip commands, logs, URLs, requirement names and user data before producing a shareable summary.
  const summary = witnessShare.parse({
    id: run.id,
    schema: run.schema,
    version: run.version,
    commit: run.commit,
    configHash: run.configHash,
    planHash: run.planHash,
    policy: run.policy,
    results: run.results.map(({ id, status, durationMs, exitCode }) => ({
      id,
      status,
      durationMs,
      ...(exitCode === undefined ? {} : { exitCode }),
    })),
  });
  const input = {
    version: 1,
    source: "proofship-shipwitness-combined",
    createdAt: new Date().toISOString(),
    review,
    proofship: {
      candidateCommit: report.candidateCommit || null,
      planSHA256: report.planSHA256,
      reportSHA256: hash(reportBytes),
      comparisons: report.comparisons.map(({ id, status }) => ({ id, status })),
      passed: report.passed,
      verifiedScreenshots: proofCount,
    },
    shipwitness: {
      summary,
      runSHA256: hash(runBytes),
      verifiedScreenshots: seen.size,
    },
  };
  return combinedReport.parse({ ...input, decision: reviewDecision(input) });
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  try {
    if (
      process.env.CI ||
      process.argv.slice(2).join(" ") !== "--confirm-reviewed-evidence"
    )
      throw Error(
        "Use locally after reviewing both source runs and the candidate revision: --confirm-reviewed-evidence",
      );
    await directory(".local");
    const report = await combineEvidence(".local/combined");
    const path = ".local/combined/combined-" + Date.now() + ".json";
    await writeFile(path, JSON.stringify(report, null, 2), { flag: "wx" });
    console.log(
      report.decision.status,
      report.decision.reasons,
      "\nReport:",
      path,
    );
    if (report.decision.status === "blocked") process.exitCode = 1;
  } catch (e) {
    console.error(e.message);
    process.exitCode = 1;
  }
}
