import * as z from "zod";
export const checks = {
  mobile: {
    title: "Mobile checkout",
    expected: "Checkout fits at 375 px and the order button is visible.",
  },
  coupon: {
    title: "Coupon validation",
    expected: "Reject BAD at $48.00 and accept SAVE10 at $43.20.",
  },
  duplicate: {
    title: "Duplicate orders",
    expected: "Two submissions create one order.",
  },
  confirmation: {
    title: "Order confirmation",
    expected: "Display confirmation after the first submission.",
  },
  capacity: {
    title: "Seat limit",
    expected: "Reject five seats when only three remain and display the limit.",
  },
  requiredEmail: {
    title: "Email validation",
    expected: "Show an error and create no booking for an empty email.",
  },
  cancellation: {
    title: "Cancel reservation",
    expected: "Cancelling a reservation returns the active count to zero.",
  },
  manual: { title: "Manual review", expected: "Review with the client." },
};
export const scopes = [
  "Existing requirement",
  "Potential defect",
  "New feature",
  "Scope modification",
  "Duplicate request",
  "Ambiguous requirement",
] as const;
export const requirement = z.strictObject({
  id: z.string().regex(/^REQ-[0-9]{2,4}$/),
  title: z.string().trim().min(1).max(100),
  quote: z.string().trim().min(1).max(700),
  second: z.number().int().min(0).max(86400),
  scope: z.enum(scopes),
  check: z.enum([
    "mobile",
    "coupon",
    "duplicate",
    "confirmation",
    "capacity",
    "requiredEmail",
    "cancellation",
    "manual",
  ]),
  criterion: z.string().trim().min(1).max(500),
  inferred: z.boolean(),
});
export const brief = z
  .strictObject({
    project: z.string().trim().min(1).max(80),
    requirements: z.array(requirement).min(1).max(40),
  })
  .refine(
    (b) =>
      new Set(b.requirements.map((r) => r.id)).size === b.requirements.length,
    "Repeated requirement ID",
  );
export type Brief = z.infer<typeof brief>;
export type Item = z.infer<typeof requirement>;
export function plan(r: Item) {
  const executable =
    r.check !== "manual" &&
    !r.inferred &&
    r.criterion === checks[r.check].expected &&
    ["Existing requirement", "Potential defect"].includes(r.scope);
  return {
    id: r.id,
    operation: executable ? r.check : "manual",
    expected: r.criterion,
    target: executable
      ? ["capacity", "requiredEmail", "cancellation"].includes(r.check)
        ? "Kiln Studio"
        : "Fieldwork sandbox"
      : "Manual",
    approvalRequired: true,
  };
}
export function suggest(lines: string) {
  const seen = new Set<string>();
  const requirements = lines
    .trim()
    .split(/\r?\n/)
    .map((line, i) => {
      const m = /^(\d+)\|(.+)$/.exec(line);
      if (!m) throw Error("Use seconds|quote on each line");
      const quote = m[2].trim();
      const check = /coupon|discount/i.test(quote)
        ? "coupon"
        : /duplicate|two orders|twice/i.test(quote)
          ? "duplicate"
          : /confirmation/i.test(quote)
            ? "confirmation"
            : /phone|mobile/i.test(quote)
              ? "mobile"
              : "manual";
      const scope = seen.has(quote)
        ? scopes[4]
        : /notification/i.test(quote)
          ? scopes[2]
          : check === "manual" || /disable.*enable|enable.*disable/i.test(quote)
            ? scopes[5]
            : /instead|stacking/i.test(quote)
              ? scopes[3]
              : /broken|two orders|bug/i.test(quote)
                ? scopes[1]
                : scopes[0];
      seen.add(quote);
      return {
        id: "REQ-" + String(i + 1).padStart(2, "0"),
        title:
          scope === scopes[2] ? "Shipping notifications" : checks[check].title,
        quote,
        second: Number(m[1]),
        check,
        scope,
        criterion: checks[check].expected,
        inferred: false,
      };
    });
  return brief.parse({ project: "Fieldwork checkout", requirements });
}
export type Result = {
  id: string;
  build: "original" | "patched";
  passed: boolean;
  actual: string;
  ms: number;
  sha256: string;
  file: string;
};
export type Evidence = {
  boundary?: {
    seats: number;
    build: string;
    active: number;
    message: string;
  }[];
  commit: string;
  run: string;
  at: string;
  browser: string;
  results: Result[];
};
export const origin = "https://saifmodan2006.github.io/proofship-demo/";
export const repo = "https://github.com/saifmodan2006/proofship-demo";
