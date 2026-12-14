import * as z from "zod";
import { brief, plan, type Brief } from "./contract.ts";
export const approval = z.strictObject({
  id: z.string().regex(/^REQ-[0-9]{2,4}$/),
  approved: z.boolean(),
  at: z.string().datetime(),
});
export type Decision = z.infer<typeof approval>;
export const packet = z.strictObject({
  doc: brief,
  history: z.array(approval).max(1000),
});
export function compile(input: unknown) {
  const { doc, history } = packet.parse(input);
  const ids = new Set(doc.requirements.map((r) => r.id));
  const selected = new Set<string>();
  for (const event of history) {
    if (!ids.has(event.id)) throw Error("Unknown decision");
    if (selected.has(event.id) === event.approved)
      throw Error("Invalid decision transition");
    if (event.approved) selected.add(event.id);
    else selected.delete(event.id);
  }
  return doc.requirements
    .filter((r) => selected.has(r.id))
    .map(plan)
    .filter((p) => p.operation !== "manual");
}
export function record(
  doc: Brief,
  history: Decision[],
  id: string,
  approved: boolean,
) {
  const next = [...history, { id, approved, at: new Date().toISOString() }];
  compile({ doc, history: next });
  return next;
}
