import { useState } from "react";
import { repo, type Evidence } from "./contract";

export function Boundary({ log }: { log: Evidence }) {
  const [seats, setSeats] = useState(4);
  const rows = log.boundary;
  const find = (n: number, b: string) =>
    rows?.find((r) => r?.seats === n && r.build === b);
  const valid =
    Array.isArray(rows) &&
    rows.length === 8 &&
    [2, 3, 4, 5].every((n) =>
      ["original", "patched"].every((b) => {
        const row = find(n, b);
        const accepted = b === "original" || n <= 3;
        return (
          row?.active === (accepted ? 1 : 0) &&
          row?.message ===
            (accepted ? "Reservation confirmed" : "Only 3 seats left")
        );
      }),
    );
  if (!valid)
    return (
      <p>Seat comparison unavailable. Review the individual checks below.</p>
    );
  return (
    <section className="box limits" aria-label="Seat comparison">
      <div>
        <div className="kicker">Extra Playwright checks · 3 seats left</div>
        <h2>Does the last seat still book?</h2>
        <div role="group" className="actions" aria-label="Seats requested">
          {[2, 3, 4, 5].map((n) => (
            <button
              key={n}
              aria-pressed={n === seats}
              onClick={() => setSeats(n)}
            >
              {n} seats
            </button>
          ))}
        </div>
      </div>
      <div aria-live="polite" aria-atomic="true" className="verdict">
        <strong>
          {seats} requested ·{" "}
          {seats <= 3
            ? "Both versions accept the booking"
            : "Only the patch blocks overbooking"}
        </strong>
        {["original", "patched"].map((b) => {
          const row = find(seats, b)!;
          return (
            <div key={b}>
              <b>{b === "original" ? "Original" : "Patched"}</b>
              <span>
                {row.message} · {row.active} active
              </span>
            </div>
          );
        })}
      </div>
      <div className="reviewLinks">
        <a href="./studio-evidence.json" target="_blank" rel="noreferrer">
          Recorded test data ↗
        </a>
        <a
          href="https://www.youtube.com/watch?v=cFuYlR2PX-0"
          target="_blank"
          rel="noreferrer"
        >
          Watch the 70s demo ↗
        </a>
        <Feedback />
      </div>
    </section>
  );
}
export function Feedback() {
  const url =
    repo +
    "/issues/new?" +
    new URLSearchParams({
      title: "Demo feedback — ",
      body: "Please use synthetic examples only. This issue will be public.\n\nWhat did you try?\n\nWhat were you expecting?\n\nWhat evidence would you need before signing off?\n",
    });
  return (
    <details className="feedback">
      <summary>Give feedback</summary>
      <p>
        What’s missing before you’d sign off? Use demo examples only. GitHub
        issues are public and require sign-in. No workspace data is attached.
      </p>
      <a href={url} target="_blank" rel="noreferrer">
        Draft a GitHub issue ↗
      </a>
    </details>
  );
}
