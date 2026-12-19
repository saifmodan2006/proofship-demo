import { createHash } from "node:crypto";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { reportSchema } from "../src/project.ts";
import { regularFile, directory } from "./project.mjs";

export function formatSummary(report) {
  const r = reportSchema.parse(report);
  const lines = [
    "## ProofShip acceptance comparison",
    "",
    "Recorded local report (editable, not a signed attestation). Review the selected requirements and evidence before approving a release.",
    "",
    "| Case | Original | Patched | Outcome |",
    "|---|---|---|---|",
    ...r.comparisons.map(
      (c) =>
        "| " +
        c.id +
        " | " +
        c.original +
        " | " +
        c.patched +
        " | " +
        c.status +
        " |",
    ),
    "",
    "Plan SHA-256: `" + r.planSHA256 + "`",
    "",
    "Included screenshot digests checked by the local report-summary command. Raw observations, file paths and staging URLs are omitted.",
  ];
  return lines.join("\n") + "\n";
}
export async function readVerifiedSummary(folder) {
  await directory(folder);
  const report = reportSchema.parse(
    JSON.parse(
      (await regularFile(join(folder, "report.json"), 1_000_000)).toString(
        "utf8",
      ),
    ),
  );
  await directory(join(folder, "screenshots"));
  for (const r of report.results) {
    if (!r.screenshot) continue;
    const bytes = await regularFile(join(folder, r.screenshot.file), 4_000_000);
    if (
      bytes.subarray(0, 8).toString("hex") !== "89504e470d0a1a0a" ||
      createHash("sha256").update(bytes).digest("hex") !== r.screenshot.sha256
    )
      throw Error("Screenshot digest or format differs");
  }
  return formatSummary(report);
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  try {
    const id = process.argv[2];
    if (!/^run-[A-Za-z0-9]+$/.test(id || ""))
      throw Error("Supply a local project run folder name such as run-AbCd12");
    await directory(".local");
    await directory(".local/project-runs");
    console.log(await readVerifiedSummary(join(".local/project-runs", id)));
  } catch (e) {
    console.error(e.message);
    process.exitCode = 1;
  }
}
