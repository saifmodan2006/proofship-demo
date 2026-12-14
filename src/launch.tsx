import { useState } from "react";
import { repo, type Brief, type Evidence } from "./contract.ts";
import type { Workspace } from "./store.ts";
export function Introduction({ start }: { start: (name: string) => void }) {
  return (
    <section className="intro">
      <div className="pitch">
        <div className="kicker">ProofShip / Delivery verification</div>
        <h1>
          From “fix this” to <em>proof it works.</em>
        </h1>
        <p>
          Trace a client request from the exact moment it was spoken to a
          browser check you can inspect. See what failed, what changed and what
          still needs a decision.
        </p>
        <div className="actions">
          <button className="primary" onClick={() => start("studio")}>
            Explore the booking demo →
          </button>
          <button onClick={() => start("brief")}>Try checkout</button>
        </div>
        <small>Synthetic recordings · Recorded test runs · No sign-in</small>
      </div>
      <div className="specimen">
        <div className="between">
          <span>01 / KILN STUDIO</span>
          <time>00:00</time>
        </div>
        <blockquote>
          “Please block this and show me the limit instead of confirming.”
        </blockquote>
        <div className="pair">
          {["original", "patched"].map((t, i) => (
            <div key={t}>
              <span className={i ? "patchLabel" : "originalLabel"}>
                {i ? "✓ Patched" : "× Original"}
              </span>
              <img
                alt={t + " studio checkout"}
                src={"./proof/studio-REQ-01-" + t + ".png"}
              />
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
export function Process() {
  return (
    <section className="steps">
      <div>
        <b>01　Understand</b>
        <p>
          GPT-6.3 Astra in Codex received the audio and timed frames. The
          recording itself stays out of the public test runner’s inputs.
        </p>
      </div>
      <div>
        <b>02　Review</b>
        <p>
          ProofShip MCP checks proposed assertions against a fixed catalog.
          Unclear or inferred work stays manual.
        </p>
      </div>
      <div>
        <b>03　Verify</b>
        <p>
          GitHub Actions tests two sandbox apps. Imported briefs stay on your
          device. No third-party sites are tested.
        </p>
      </div>
    </section>
  );
}
type Receipt = {
  output: Brief;
  model: string;
  frameTimes: number[];
  elapsedMs: number;
  videoSHA256: string;
  calls: string[];
};
export function Lab({
  receipts,
  load,
}: {
  receipts: Receipt[];
  load: (b: Brief) => void;
}) {
  const [n, pick] = useState(0);
  const r = receipts[n];
  return (
    <section className="box padded">
      <div className="kicker">One controlled example · recorded analysis</div>
      <h2>What did “this” mean?</h2>
      <p>
        At 00:00 the client never names a field. Both runs used GPT-6.3 Astra
        via Codex. The media run used extracted audio and frames with supplied
        segment boundaries. No native MP4 upload or live model call occurs on
        this page.
      </p>
      <div className="comparison">
        {receipts.slice(0, 2).map((x, i) => (
          <div key={i}>
            <b>{i ? "Audio + four frames" : "Transcript only"}</b>
            <h3>{x.output.requirements[0].title}</h3>
            <p>{x.output.requirements[0].criterion}</p>
            <small>
              {(x.elapsedMs / 1000).toFixed(1)} seconds ·{" "}
              {x.output.requirements[0].scope}
            </small>
          </div>
        ))}
      </div>
      <h3>Inspect model output</h3>
      <div className="actions">
        {["Studio transcript", "Studio media", "Checkout media"].map(
          (label, j) => (
            <button key={j} aria-pressed={n === j} onClick={() => pick(j)}>
              {label}
            </button>
          ),
        )}
      </div>
      {r.output.requirements.map((x) => (
        <div key={x.id} className="report">
          <time>
            {x.second}s · {x.id}
          </time>
          <span>{x.title}</span>
          <span>{x.scope}</span>
          <strong>
            {x.inferred
              ? "Inferred · manual"
              : x.check === "manual"
                ? "Manual"
                : "Proposed"}
          </strong>
        </div>
      ))}
      <p>
        <small>
          {r.model} · {r.calls.join(" → ")} · Frame times{" "}
          {r.frameTimes.join(", ") || "none"}
        </small>
      </p>
      <div className="actions">
        <button className="primary" onClick={() => load(r.output)}>
          Review as new import
        </button>
        <a
          href={
            "./" +
            ["studio-transcript", "studio-media", "brief-media"][n] +
            ".json"
          }
          download
        >
          Download analysis record
        </a>
      </div>
    </section>
  );
}
export function ReportDetails({
  doc,
  log,
  local,
  saved,
}: {
  doc: Brief;
  log: Evidence;
  local: boolean;
  saved?: Workspace;
}) {
  return (
    <div className="details">
      <h3>Acceptance and evidence</h3>
      {doc.requirements.map((r) => (
        <article key={r.id}>
          <b>
            {r.id} · {r.title}
          </b>
          <p>“{r.quote}”</p>
          <p>{r.criterion}</p>
          {local ? (
            <small>
              {r.inferred
                ? "Inferred · manual review"
                : "Imported · unverified"}
            </small>
          ) : log.results.some((v) => v.id === r.id) ? (
            log.results
              .filter((v) => v.id === r.id)
              .map((v) => (
                <p key={v.file}>
                  <b>
                    {v.build} · {v.passed ? "Passed" : "Failed"}
                  </b>
                  　{v.actual} <a href={"./" + v.file}>Screenshot</a>
                </p>
              ))
          ) : (
            <p>Outside scope · Manual review required</p>
          )}
        </article>
      ))}
      <h3>Decision history</h3>
      {local ? (
        saved?.history?.length ? (
          saved.history.map((h, i) => (
            <p key={i}>
              {h.at} · {h.id} · {h.approved ? "Approved" : "Reopened"} by local
              reviewer
            </p>
          ))
        ) : (
          <p>No recorded decisions.</p>
        )
      ) : (
        <p>
          Reviewed synthetic test list ·{" "}
          <a href={repo + "/blob/" + log.commit + "/tools/review.json"}>
            Scope at {log.commit.slice(0, 7)}
          </a>
          . No client acceptance recorded.
        </p>
      )}
    </div>
  );
}
