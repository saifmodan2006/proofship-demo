import { useState } from "react";
import { combinedReport, type CombinedReport } from "./release.ts";
import type { ProjectPlan } from "./project.ts";
async function sha(text: string) {
  return Array.from(
    new Uint8Array(
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)),
    ),
    (b) => b.toString(16).padStart(2, "0"),
  ).join("");
}
export function EngineeringEvidence({
  plan,
  planText,
}: {
  plan: ProjectPlan;
  planText: string;
}) {
  const [item, setItem] = useState<CombinedReport>();
  const [error, setError] = useState("");
  async function read(f?: File) {
    if (!f) return;
    setItem(undefined);
    setError("");
    try {
      if (f.size > 150000) throw Error("Combined report exceeds 150 KB.");
      const r = combinedReport.parse(JSON.parse(await f.text()));
      if (
        r.proofship.planSHA256 !== (await sha(planText)) ||
        r.proofship.candidateCommit !== (plan.candidateCommit || null)
      )
        throw Error(
          "Combined report does not match this project's exact plan and declared revision.",
        );
      if (
        r.proofship.comparisons.length !== plan.cases.length ||
        r.proofship.comparisons.some(
          (c) => !plan.cases.some((p) => p.id === c.id),
        )
      )
        throw Error("Combined report does not match the case set.");
      setItem(r);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Invalid report.");
    }
  }
  return (
    <section className="box padded" aria-label="Engineering evidence">
      <h2>ShipWitness + ProofShip</h2>
      <p>
        Combine engineering checks (build, tests, API, security) with browser
        acceptance evidence for the same reviewed candidate.
      </p>
      <p>
        <a href="https://github.com/saifmodan2006/ShipWitness">
          ShipWitness verification CLI
        </a>{" "}
        ·{" "}
        <a href="https://github.com/saifmodan2006/proofship-demo#combine-shipwitness-and-proofship-evidence">
          Integration setup
        </a>
      </p>
      <label>
        Import combined release report{" "}
        <input
          type="file"
          accept=".json"
          onChange={(e) => void read(e.target.files?.[0])}
        />
      </label>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {item && (
        <>
          <p
            className={
              item.decision.status === "review-ready" ? "pass" : "fail"
            }
          >
            {item.decision.status === "review-ready"
              ? "Ready for human release review"
              : "Blocked"}
          </p>
          <p>
            Imported metadata is editable, not a signed attestation. Confirm
            original runs and revision before shipping.
          </p>
          <p>
            Candidate <code>{item.review.candidateCommit.slice(0, 12)}</code> ·{" "}
            {item.proofship.verifiedScreenshots} acceptance screenshot hashes
            recorded
          </p>
          {item.decision.reasons.length > 0 && (
            <ul>
              {item.decision.reasons.map((r) => (
                <li key={r}>{r}</li>
              ))}
            </ul>
          )}
          <div className="editorGrid">
            <div>
              <h3>Engineering</h3>
              <ul>
                {item.shipwitness.summary.results.map((r) => (
                  <li key={r.id}>
                    <strong>{r.id}</strong> · {r.status}
                    {item.review.requiredChecks.includes(r.id)
                      ? " · required"
                      : ""}
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <h3>Acceptance</h3>
              <ul>
                {item.proofship.comparisons.map((c) => (
                  <li key={c.id}>
                    <strong>{c.id}</strong> · {c.status}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </>
      )}
    </section>
  );
}
