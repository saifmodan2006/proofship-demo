import { useEffect, useState } from "react";
import {
  defaultProject,
  projectPlan,
  reportSchema,
  type ProjectPlan,
  type ProjectReport,
} from "./project.ts";

const storageKey = "proofship-projects-v2";
type Entry = { id: string; name: string; plan: string };
const template = (name: string) =>
  JSON.stringify({ ...defaultProject, project: name }, null, 2) + "\n";
function restore(): Entry[] {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(storageKey) || "[]");
    return Array.isArray(raw)
      ? raw
          .filter(
            (v): v is Entry =>
              v &&
              typeof v.id === "string" &&
              typeof v.name === "string" &&
              typeof v.plan === "string" &&
              v.name.length <= 80 &&
              v.plan.length <= 100000,
          )
          .slice(0, 20)
      : [];
  } catch {
    return [];
  }
}
function saveFile(filename: string, text: string, mime = "application/json") {
  const a = document.createElement("a"),
    url = URL.createObjectURL(new Blob([text], { type: mime }));
  a.download = filename;
  a.href = url;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
async function digest(bytes: BufferSource) {
  return Array.from(
    new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)),
    (b) => b.toString(16).padStart(2, "0"),
  ).join("");
}
function checkPlan(report: ProjectReport, plan: ProjectPlan) {
  if (
    report.project !== plan.project ||
    report.viewport.width !== plan.viewport.width ||
    report.viewport.height !== plan.viewport.height ||
    report.comparisons.length !== plan.cases.length
  )
    throw Error("Report does not match the current plan.");
  for (const result of report.results) {
    const c = plan.cases.find((c) => c.id === result.id);
    if (!c || c.title !== result.title)
      throw Error("Unexpected case in report.");
    const assertions = c.steps.flatMap((s, i) =>
      s.action.startsWith("assert")
        ? [
            {
              step: i + 1,
              action: s.action,
              target: "target" in s ? s.target : undefined,
              expected: "expected" in s ? s.expected : true,
            },
          ]
        : [],
    );
    if (
      result.status === "pass" &&
      result.observations.length !== assertions.length
    )
      throw Error("Passing case is missing an assertion.");
    for (const [i, o] of result.observations.entries()) {
      const a = assertions[i];
      if (
        !a ||
        a.step !== o.step ||
        a.action !== o.action ||
        a.target !== o.target ||
        a.expected !== o.expected
      )
        throw Error("Report observations differ from the reviewed plan.");
    }
  }
}
export function Projects() {
  const [entries, setEntries] = useState<Entry[]>(restore);
  const [selected, setSelected] = useState(() => restore()[0]?.id || "");
  const [error, setError] = useState("");
  const [report, setReport] = useState<ProjectReport>();
  const [files, setFiles] = useState<File[]>([]);
  const [verified, setVerified] = useState(false);
  const [working, setWorking] = useState(false);
  const [reviewed, setReviewed] = useState(false);
  const [images, setImages] = useState<Record<string, string>>({});
  const entry = entries.find((e) => e.id === selected);
  const validated = (() => {
    try {
      return projectPlan.parse(JSON.parse(entry?.plan || ""));
    } catch {
      return undefined;
    }
  })();
  useEffect(() => {
    try {
      localStorage.setItem(storageKey, JSON.stringify(entries));
    } catch {
      setError("Browser storage unavailable. Export your plan before leaving.");
    }
  }, [entries]);
  useEffect(
    () => () => Object.values(images).forEach(URL.revokeObjectURL),
    [images],
  );
  function reset() {
    setReport(undefined);
    setVerified(false);
    setFiles([]);
    setImages({});
    setReviewed(false);
    setError("");
  }
  function add() {
    if (entries.length >= 20) return setError("Maximum 20 local projects.");
    const name = "Project " + (entries.length + 1),
      id = crypto.randomUUID();
    setEntries([...entries, { id, name, plan: template(name) }]);
    setSelected(id);
    reset();
  }
  function update(plan: string) {
    if (!entry || new TextEncoder().encode(plan).length > 100000)
      return setError("Plan must be under 100 KB.");
    let name = entry.name;
    try {
      const p = projectPlan.parse(JSON.parse(plan));
      name = p.project;
    } catch {}
    setEntries(
      entries.map((e) => (e.id === entry.id ? { ...e, plan, name } : e)),
    );
    reset();
  }
  function remove() {
    if (!entry || !confirm("Delete this local project draft?")) return;
    const next = entries.filter((e) => e.id !== entry.id);
    setEntries(next);
    setSelected(next[0]?.id || "");
    reset();
  }
  async function importReport(f?: File) {
    if (!f || !entry || !validated) return;
    setWorking(true);
    setVerified(false);
    setImages({});
    setReport(undefined);
    setFiles([]);
    setError("");
    try {
      if (f.size > 1000000) throw Error("Report must be under 1 MB.");
      const r = reportSchema.parse(JSON.parse(await f.text()));
      if ((await digest(new TextEncoder().encode(entry.plan))) !== r.planSHA256)
        throw Error(
          "Report plan SHA-256 differs. Import the exact original plan.json first.",
        );
      checkPlan(r, validated);
      setReport(r);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Invalid report");
    } finally {
      setWorking(false);
    }
  }
  async function verifyImages() {
    if (!report) return;
    setWorking(true);
    setVerified(false);
    setImages({});
    setError("");
    const next: Record<string, string> = {};
    try {
      const screenshots = report.results.flatMap((r) =>
        r.screenshot ? [r.screenshot] : [],
      );
      if (
        screenshots.length !== files.length ||
        new Set(files.map((f) => f.name)).size !== files.length
      )
        throw Error("Select exactly the report's screenshot files.");
      if (files.reduce((n, f) => n + f.size, 0) > 40_000_000)
        throw Error("Screenshots exceed the 40 MB limit.");
      for (const s of screenshots) {
        const f = files.find((f) => f.name === s.file.split("/").at(-1));
        if (!f || f.size > 4_000_000)
          throw Error("Missing or oversized screenshot: " + s.file);
        const bytes = await f.arrayBuffer(),
          magic = new Uint8Array(bytes).slice(0, 8);
        if (
          magic.join(",") !== "137,80,78,71,13,10,26,10" ||
          (await digest(bytes)) !== s.sha256
        )
          throw Error("Screenshot hash or format mismatch: " + f.name);
        next[s.file] = URL.createObjectURL(
          new Blob([bytes], { type: "image/png" }),
        );
      }
      setImages(next);
      setVerified(true);
    } catch (e) {
      Object.values(next).forEach(URL.revokeObjectURL);
      setError(e instanceof Error ? e.message : "Verification failed");
    } finally {
      setWorking(false);
    }
  }
  return (
    <section className="projectDesk" aria-label="Project workspace">
      <div className="box padded">
        <div className="between">
          <div>
            <h2>Your projects</h2>
            <p>
              Write an acceptance plan, run it locally and inspect fresh
              evidence.
            </p>
          </div>
          <button
            className="primary"
            onClick={add}
            disabled={working || entries.length >= 20}
          >
            New project
          </button>
        </div>
        <p className="muted">
          On the public demo use synthetic or redacted inputs only. Projects are
          saved in this browser, not an account. For private team work use the
          local service.
        </p>
        <div
          className="actions switch"
          role="group"
          aria-label="Select project"
        >
          {entries.map((e) => (
            <button
              key={e.id}
              aria-pressed={e.id === selected}
              disabled={working}
              onClick={() => {
                setSelected(e.id);
                reset();
              }}
            >
              {e.name}
            </button>
          ))}
        </div>
        {!entry && <p>Create your first project to start.</p>}
        {entry && (
          <>
            <div className="between">
              <h3>{entry.name}</h3>
              <button onClick={remove} disabled={working}>
                Delete project
              </button>
            </div>
            <label>
              Acceptance plan JSON{" "}
              <textarea
                rows={12}
                maxLength={100000}
                value={entry.plan}
                disabled={working}
                onChange={(e) => update(e.target.value)}
              />
            </label>
            <div className="actions">
              <label>
                Import plan{" "}
                <input
                  type="file"
                  accept=".json"
                  disabled={working}
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (f) {
                      if (f.size > 100000)
                        return setError("Plan exceeds 100 KB.");
                      update(await f.text());
                    }
                  }}
                />
              </label>
              <button
                disabled={!validated}
                onClick={() => entry && saveFile("plan.json", entry.plan)}
              >
                Download plan
              </button>
            </div>
            {validated ? (
              <>
                <p className="pass">
                  {validated.cases.length} valid test case(s) ·{" "}
                  {validated.viewport.width} × {validated.viewport.height}
                </p>
                <label>
                  <input
                    type="checkbox"
                    checked={reviewed}
                    onChange={(e) => setReviewed(e.target.checked)}
                  />{" "}
                  I reviewed every operation and expected outcome.
                </label>
                <button
                  className="primary"
                  disabled={!reviewed}
                  onClick={() => saveFile("plan.json", entry.plan)}
                >
                  Export reviewed plan
                </button>
              </>
            ) : (
              <p className="fail">
                The JSON is not a valid project plan. Use the documented
                operation schema.
              </p>
            )}
            <details>
              <summary>How to execute</summary>
              <p>
                Run the CLI on your own workstation. No API keys or hosted test
                runner are required.
              </p>
              <pre>
                npm ci --ignore-scripts{"\n"}npm run verify:project -- --local
                --confirm-reviewed{"\n"}npm run verify:live --
                --confirm-owned-staging
              </pre>
              <a href="https://github.com/saifmodan2006/proofship-demo#verify-a-different-prototype-locally">
                Setup instructions
              </a>
            </details>
          </>
        )}
      </div>
      {entry && validated && (
        <div className="box padded">
          <h2>Inspect a fresh report</h2>
          <label>
            Import report.json{" "}
            <input
              type="file"
              accept=".json"
              disabled={working}
              onChange={(e) => void importReport(e.target.files?.[0])}
            />
          </label>
          {report && (
            <>
              <p>
                Reported {report.comparisons.length} comparison(s) ·{" "}
                {report.source === "local-live-project"
                  ? "Reviewed staging targets"
                  : "Offline HTML"}
              </p>
              <p>
                Plan digest matched; report consistency checked. The report is
                editable and not independently signed.
              </p>
              <label>
                Choose all report screenshots{" "}
                <input
                  type="file"
                  multiple
                  accept=".png"
                  disabled={working}
                  onChange={(e) => {
                    setFiles(Array.from(e.target.files || []));
                    setVerified(false);
                    setImages({});
                  }}
                />
              </label>
              <button
                onClick={verifyImages}
                disabled={working || !files.length}
              >
                {working ? "Checking hashes…" : "Verify screenshot hashes"}
              </button>
              <p className={verified ? "pass" : "muted"}>
                {verified
                  ? "Screenshot integrity verified for included files."
                  : "Unverified screenshot evidence. Do not use this as release sign-off."}
              </p>
              {report.comparisons.map((c) => (
                <article className="projectCase" key={c.id}>
                  <div className="between">
                    <strong>
                      {c.id} ·{" "}
                      {validated.cases.find((t) => t.id === c.id)?.title}
                    </strong>
                    <span
                      className={
                        ["fixed", "preserved"].includes(c.status)
                          ? "pass"
                          : "fail"
                      }
                    >
                      {c.status}
                    </span>
                  </div>
                  <div className="projectProofs">
                    {report.results
                      .filter((r) => r.id === c.id)
                      .map((r) => (
                        <div key={r.build}>
                          <b>
                            {r.build} · {r.status}
                          </b>
                          {r.screenshot && images[r.screenshot.file] && (
                            <img
                              alt={r.build + " " + r.title}
                              src={images[r.screenshot.file]}
                            />
                          )}
                          <ul>
                            {r.observations.map((o) => (
                              <li key={o.step}>
                                {o.action}: {String(o.actual)} (expected{" "}
                                {String(o.expected)})
                              </li>
                            ))}
                          </ul>
                          {r.error && <p>{r.error}</p>}
                        </div>
                      ))}
                  </div>
                </article>
              ))}
              <button onClick={() => window.print()}>Print report</button>
            </>
          )}
        </div>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
