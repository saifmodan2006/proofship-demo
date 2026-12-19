import * as z from "zod";
const id = z.string().regex(/^[A-Za-z][A-Za-z0-9_-]{0,63}$/);
const value = z.string().max(1000);
export const step = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("click"), target: id }),
  z.strictObject({ action: z.literal("fill"), target: id, value }),
  z.strictObject({
    action: z.literal("assertText"),
    target: id,
    expected: value,
  }),
  z.strictObject({
    action: z.literal("assertValue"),
    target: id,
    expected: value,
  }),
  z.strictObject({
    action: z.literal("assertVisible"),
    target: id,
    expected: z.boolean(),
  }),
  z.strictObject({
    action: z.literal("assertEnabled"),
    target: id,
    expected: z.boolean(),
  }),
  z.strictObject({ action: z.literal("assertNoOverflow") }),
]);
const testCase = z
  .strictObject({
    id,
    title: z.string().trim().min(1).max(120),
    steps: z.array(step).min(1).max(12),
  })
  .refine(
    (c) => !!c.steps.at(-1)?.action.startsWith("assert"),
    "End every case with an assertion",
  );
export const projectPlan = z
  .strictObject({
    version: z.literal(1),
    project: z.string().trim().min(1).max(80),
    viewport: z.strictObject({
      width: z.number().int().min(320).max(1920),
      height: z.number().int().min(400).max(1080),
    }),
    cases: z.array(testCase).min(1).max(20),
  })
  .refine(
    (p) =>
      new Set(p.cases.map((c) => c.id.toLowerCase())).size === p.cases.length,
    "Duplicate case ID",
  );

export type ProjectPlan = z.infer<typeof projectPlan>;
export type ProjectStep = z.infer<typeof step>;

const status = z.enum(["pass", "fail", "error"]);
const sha = z.string().regex(/^[a-f0-9]{64}$/);
const comparisonStatus = z.enum([
  "inconclusive",
  "fixed",
  "preserved",
  "regression",
  "still-failing",
]);
const result = z.strictObject({
  id,
  title: z.string().min(1).max(120),
  build: z.enum(["original", "patched"]),
  status,
  observations: z
    .array(
      z.strictObject({
        step: z.number().int().min(1).max(12),
        action: z.enum([
          "assertText",
          "assertValue",
          "assertVisible",
          "assertEnabled",
          "assertNoOverflow",
        ]),
        target: id.optional(),
        expected: z.union([z.string().max(1000), z.boolean()]),
        actual: z.union([z.string().max(2000), z.boolean(), z.null()]),
        passed: z.boolean(),
      }),
    )
    .max(12),
  error: z.string().max(1000).nullable(),
  screenshot: z
    .strictObject({
      file: z
        .string()
        .regex(
          /^screenshots\/[A-Za-z][A-Za-z0-9_-]{0,63}-(original|patched)\.png$/,
        ),
      sha256: sha,
    })
    .nullable(),
  elapsedMs: z.number().int().nonnegative(),
});
type Result = z.infer<typeof result>;
export function compareCases(
  results: Pick<Result, "id" | "build" | "status">[],
  ids: string[],
) {
  return ids.map((id) => {
    const original =
      results.find((r) => r.id === id && r.build === "original")?.status ??
      "error";
    const patched =
      results.find((r) => r.id === id && r.build === "patched")?.status ??
      "error";
    const status =
      original === "error" || patched === "error"
        ? "inconclusive"
        : original === "pass" && patched === "pass"
          ? "preserved"
          : original === "fail" && patched === "pass"
            ? "fixed"
            : original === "pass"
              ? "regression"
              : "still-failing";
    return { id, original, patched, status: comparisonStatus.parse(status) };
  });
}
export const reportSchema = z
  .strictObject({
    version: z.literal(1),
    source: z.enum(["local-custom-project", "local-live-project"]),
    project: z.string().min(1).max(80),
    at: z.iso.datetime(),
    browser: z.string().min(1).max(100),
    viewport: projectPlan.shape.viewport,
    planSHA256: sha,
    fixtureSHA256: z.strictObject({ original: sha, patched: sha }).optional(),
    targets: z
      .strictObject({
        original: z.string().max(2048),
        patched: z.string().max(2048),
      })
      .optional(),
    passed: z.boolean(),
    comparisons: z
      .array(
        z.strictObject({
          id,
          original: status,
          patched: status,
          status: comparisonStatus,
        }),
      )
      .min(1)
      .max(20),
    results: z.array(result).min(2).max(40),
  })
  .superRefine((r, ctx) => {
    const invalid = () =>
      ctx.addIssue({
        code: "custom",
        message: "Inconsistent report; do not trust imported outcomes",
      });
    if (
      r.source === "local-live-project"
        ? !r.targets || !!r.fixtureSHA256
        : !r.fixtureSHA256 || !!r.targets
    )
      invalid();
    const ids = r.comparisons.map((c) => c.id);
    if (
      new Set(ids.map((i) => i.toLowerCase())).size !== ids.length ||
      r.results.length !== ids.length * 2
    )
      invalid();
    if (
      new Set(r.results.map((v) => v.id + "|" + v.build)).size !==
        r.results.length ||
      r.results.some((v) => !ids.includes(v.id))
    )
      invalid();
    for (const v of r.results) {
      if (
        v.screenshot &&
        v.screenshot.file !== "screenshots/" + v.id + "-" + v.build + ".png"
      )
        invalid();
      if (v.observations.some((o) => o.passed !== (o.actual === o.expected)))
        invalid();
      if (
        v.status === "pass" &&
        (!v.screenshot ||
          v.error ||
          !v.observations.length ||
          v.observations.some((o) => !o.passed))
      )
        invalid();
      if (
        v.status === "fail" &&
        (!v.screenshot || v.error || !v.observations.some((o) => !o.passed))
      )
        invalid();
      if (v.status === "error" && !v.error) invalid();
    }
    const computed = compareCases(r.results, ids);
    if (
      JSON.stringify(computed) !== JSON.stringify(r.comparisons) ||
      r.passed !==
        computed.every((c) => ["fixed", "preserved"].includes(c.status))
    )
      invalid();
  });
export type ProjectReport = z.infer<typeof reportSchema>;
export const defaultProject: ProjectPlan = {
  version: 1,
  project: "New project",
  viewport: { width: 375, height: 690 },
  cases: [
    {
      id: "REQ-01",
      title: "Verify a visible interface element",
      steps: [{ action: "assertVisible", target: "status", expected: true }],
    },
  ],
};
