import * as z from "zod";
import { revisionSHA } from "./project.ts";
const sha = z.string().regex(/^[a-f0-9]{64}$/);
const checkId = z.string().regex(/^[a-z][a-z0-9-]{0,63}$/);
const caseId = z.string().regex(/^[A-Za-z][A-Za-z0-9_-]{0,63}$/);
const evidenceStatus = z.enum([
  "passed",
  "failed",
  "skipped",
  "error",
  "timeout",
]);
const policy = z.strictObject({
  passed: z.boolean(),
  unmet: z.array(checkId).max(100),
});
const result = z.strictObject({
  id: checkId,
  status: evidenceStatus,
  durationMs: z.number().nonnegative(),
  exitCode: z.number().int().optional(),
});
const caseResult = z.strictObject({
  id: caseId,
  status: z.enum([
    "inconclusive",
    "fixed",
    "preserved",
    "regression",
    "still-failing",
  ]),
});
export const releaseReview = z
  .strictObject({
    candidateCommit: revisionSHA,
    requiredChecks: z.array(checkId).min(1).max(50),
  })
  .refine(
    (v) => new Set(v.requiredChecks).size === v.requiredChecks.length,
    "Duplicate required check",
  );
// Schema for the metadata from an actual version-pinned ShipWitness run.
export const witnessShare = z
  .strictObject({
    id: z.uuidv4(),
    schema: z.literal(2),
    version: z.literal("0.2.0"),
    commit: revisionSHA.nullable(),
    configHash: sha,
    planHash: sha,
    policy,
    results: z.array(result).min(1).max(100),
  })
  .refine(
    (v) => new Set(v.results.map((r) => r.id)).size === v.results.length,
    "Duplicate ShipWitness check",
  )
  .refine(
    (v) => v.policy.passed === (v.policy.unmet.length === 0),
    "Inconsistent ShipWitness policy",
  );
const proofSummary = z
  .strictObject({
    candidateCommit: revisionSHA.nullable(),
    planSHA256: sha,
    reportSHA256: sha,
    comparisons: z.array(caseResult).min(1).max(20),
    passed: z.boolean(),
    verifiedScreenshots: z.number().int().min(0).max(40),
  })
  .refine(
    (v) =>
      new Set(v.comparisons.map((c) => c.id.toLowerCase())).size ===
      v.comparisons.length,
    "Duplicate acceptance case",
  )
  .refine(
    (v) =>
      v.passed ===
      v.comparisons.every((c) => ["fixed", "preserved"].includes(c.status)),
    "Inconsistent acceptance policy",
  )
  .refine(
    (v) => !v.passed || v.verifiedScreenshots === v.comparisons.length * 2,
    "Passing acceptance needs every screenshot",
  );
const combinedBase = z.strictObject({
  version: z.literal(1),
  source: z.literal("proofship-shipwitness-combined"),
  createdAt: z.iso.datetime(),
  review: releaseReview,
  proofship: proofSummary,
  shipwitness: z.strictObject({
    summary: witnessShare,
    runSHA256: sha,
    verifiedScreenshots: z.number().int().min(0).max(100),
  }),
});
export type CombinedInput = z.infer<typeof combinedBase>;
export function reviewDecision(v: CombinedInput) {
  const reasons: string[] = [];
  if (
    v.proofship.candidateCommit !== v.review.candidateCommit ||
    v.shipwitness.summary.commit !== v.review.candidateCommit
  )
    reasons.push("Candidate revision mismatch or missing");
  if (!v.proofship.passed)
    reasons.push("Acceptance comparison failed or inconclusive");
  if (!v.shipwitness.summary.policy.passed)
    reasons.push("ShipWitness mandatory policy failed");
  for (const check of v.review.requiredChecks) {
    if (
      v.shipwitness.summary.results.find((r) => r.id === check)?.status !==
      "passed"
    )
      reasons.push("Required check not passed: " + check);
  }
  return {
    status: reasons.length ? ("blocked" as const) : ("review-ready" as const),
    reasons,
  };
}
export const combinedReport = combinedBase
  .extend({
    decision: z.strictObject({
      status: z.enum(["blocked", "review-ready"]),
      reasons: z.array(z.string().max(180)).max(53),
    }),
  })
  .refine(
    (v) => JSON.stringify(v.decision) === JSON.stringify(reviewDecision(v)),
    "Combined decision is inconsistent; never infer release approval",
  );
export type CombinedReport = z.infer<typeof combinedReport>;
