import * as z from "zod";
import type { ProjectPlan, ProjectStep } from "./project.ts";
const target = z.string().regex(/^[A-Za-z][A-Za-z0-9_-]{0,63}$/);
export const recording = z.strictObject({
  version: z.literal(1),
  source: z.literal("proofship-recorder"),
  truncated: z.boolean(),
  events: z
    .array(z.strictObject({ action: z.enum(["click", "input"]), target }))
    .min(1)
    .max(11),
});
export type Recording = z.infer<typeof recording>;
export function recordingDraft(plan: ProjectPlan, raw: unknown): ProjectPlan {
  const r = recording.parse(raw);
  if (plan.cases.length >= 20) throw Error("Maximum 20 cases");
  let n = 1;
  while (
    plan.cases.some((c) => c.id.toLowerCase() === ("REC-" + n).toLowerCase())
  )
    n++;
  const steps: ProjectStep[] = r.events.map((e) =>
    e.action === "click"
      ? { action: "click", target: e.target }
      : { action: "fill", target: e.target, value: "" },
  );
  // A placeholder outcome is deliberately not inferred from DOM state.
  steps.push({
    action: "assertText",
    target: "review-required",
    expected: "REVIEW AND REPLACE",
  });
  return {
    ...plan,
    cases: [
      ...plan.cases,
      {
        id: "REC-" + n,
        title: "Recorded journey — review values and outcome",
        steps,
      },
    ],
  };
}
export function hasRecordingPlaceholder(plan: ProjectPlan) {
  return plan.cases.some((c) =>
    c.steps.some((s) => "target" in s && s.target === "review-required"),
  );
}
