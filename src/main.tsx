import { Projects } from "./projects";
import { Boundary, Feedback } from "./boundary";
import { Introduction, Process, Lab, ReportDetails } from "./launch";
import { packet, compile, record } from "./approval.ts";
import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  brief,
  plan,
  repo,
  type Brief,
  type Evidence,
  type Result,
} from "./contract.ts";
import { workspace, type Workspace } from "./store.ts";
const stamp = (s: number) =>
  [Math.floor(s / 60), s % 60].map((n) => String(n).padStart(2, "0")).join(":");
function download(name: string, data: unknown) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(
    new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }),
  );
  a.download = name + ".json";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
function Proof({ r }: { r: Result }) {
  const [img, set] = useState(""),
    [large, zoom] = useState(false);
  useEffect(() => {
    let active = true,
      url = "";
    async function verify() {
      const b = await (await fetch("./" + r.file)).blob();
      const digest = Array.from(
        new Uint8Array(
          await crypto.subtle.digest("SHA-256", await b.arrayBuffer()),
        ),
        (v) => v.toString(16).padStart(2, "0"),
      ).join("");
      if (digest !== r.sha256 || b.type !== "image/png") throw Error();
      if (active) {
        url = URL.createObjectURL(b);
        set(url);
      }
    }
    verify().catch(() => {
      if (active) set("error");
    });
    return () => {
      active = false;
      URL.revokeObjectURL(url);
    };
  }, [r]);
  return (
    <article className="observation">
      <div className="between">
        <strong>{r.build === "original" ? "Original" : "Patched"}</strong>
        {img && img !== "error" ? (
          <span className={r.passed ? "pass" : "fail"}>
            {r.passed ? "✓ Passed" : "× Failed"}
          </span>
        ) : (
          <span>{img ? "Blocked" : "Checking…"}</span>
        )}
      </div>
      {img === "error" ? (
        <p>Screenshot unavailable or changed.</p>
      ) : (
        img && (
          <>
            <button
              className={"shot " + (large ? "zoom" : "")}
              aria-label={"Zoom " + r.build + " screenshot"}
              aria-pressed={large}
              onClick={() => zoom(!large)}
            >
              <img alt={r.build + " browser result: " + r.actual} src={img} />
            </button>
            <p>{r.actual}</p>
            <small title={r.sha256}>{r.ms} ms · SHA-256 verified</small>
          </>
        )
      )}
    </article>
  );
}
function App({
  demo,
  log,
  studio,
  studioLog,
  receipts,
}: {
  demo: Brief;
  log: Evidence;
  studio: Brief;
  studioLog: Evidence;
  receipts: React.ComponentProps<typeof Lab>["receipts"];
}) {
  const [target, pick] = useState("studio"),
    [intro, cover] = useState(true);
  const isStudio = target === "studio";
  if (isStudio) {
    demo = studio;
    log = studioLog;
  }
  function start(name: string) {
    pick(name);
    cover(false);
    open(false, name === "studio" ? 0 : 1);
    window.scrollTo(0, 0);
  }

  const [saved, save] = useState<Workspace>(),
    [local, mode] = useState(false),
    [index, select] = useState(0),
    [pane, show] = useState("Timeline"),
    [error, warn] = useState(""),
    [input, text] = useState(""),
    [media, attach] = useState(""),
    [ready, setReady] = useState(false);
  const video = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    workspace("get")
      .then((v) => {
        if (v) {
          const parsed = packet.parse({ doc: v.doc, history: v.history ?? [] });
          compile(parsed);
          const selected = new Set<string>();
          for (const h of parsed.history)
            if (h.approved) selected.add(h.id);
            else selected.delete(h.id);
          save({ ...parsed, approved: [...selected] });
        }
      })
      .catch(() =>
        warn("Browser storage unavailable. Demo playback still works."),
      )
      .finally(() => setReady(true));
  }, []);
  useEffect(
    () => () => {
      if (media) URL.revokeObjectURL(media);
    },
    [media],
  );
  const doc = local && saved ? saved.doc : demo;
  const item = doc.requirements[index] || doc.requirements[0];
  const runs = local ? [] : log.results.filter((r) => r.id === item.id);
  const approved = saved?.approved.includes(item.id);
  function seek() {
    const v = video.current;
    if (!v || !v.readyState) return;
    if (item.second >= v.duration) {
      warn("This timestamp is outside the recording.");
      return;
    }
    v.currentTime = Math.min(
      item.second + (local ? 0 : 0.25),
      v.duration - 0.01,
    );
  }
  useEffect(() => {
    seek();
  }, [item, pane, media, local]);
  function open(isLocal: boolean, n = 0) {
    cover(false);
    warn("");
    mode(isLocal);
    select(n);
    show("Timeline");
  }
  async function persist(value?: Workspace) {
    try {
      await workspace(value ? "save" : "clear", value);
      save(value);
      return true;
    } catch {
      warn("Storage failed. Allow IndexedDB or clear site data.");
      return false;
    }
  }
  async function importJSON() {
    if (new TextEncoder().encode(input).length > 100000)
      return warn("Use a file under 100 KB.");
    try {
      const parsed = brief.safeParse(JSON.parse(input));
      if (!parsed.success) {
        const e = parsed.error.issues[0];
        return warn(e.path.join(".") + " " + e.message);
      }
      if (saved && !confirm("Replace the saved local brief and its decisions?"))
        return;
      if (await persist({ doc: parsed.data, approved: [], history: [] })) {
        attach("");
        text("");
        open(true);
      }
    } catch {
      warn("Paste a JSON object without Markdown fences.");
    }
  }
  useEffect(() => {
    document.title =
      "ProofShip AI · " +
      (intro ? "Client feedback to verified delivery" : pane);
    if (!intro) document.getElementById("desk")?.focus({ preventScroll: true });
  }, [pane, intro]);
  const ci = log.run ? repo + "/actions/runs/" + log.run : repo;
  return (
    <>
      <a className="skip" href="#desk">
        Skip to evidence
      </a>
      <header>
        <div className="wrap between">
          <button
            className="brand"
            aria-label="ProofShip AI home"
            onClick={() => {
              start("studio");
              cover(true);
            }}
          >
            <img src="./mark.svg" alt="" />
            ProofShip <span>AI</span>
          </button>
          <nav>
            {[
              "Timeline",
              "AI analysis",
              "Report",
              "Projects",
              "Agent tools",
            ].map((t) => (
              <button
                key={t}
                aria-pressed={!intro && pane === t}
                onClick={() => {
                  cover(false);
                  show(t);
                  window.scrollTo(0, 0);
                  warn("");
                }}
              >
                {t}
              </button>
            ))}
          </nav>
          <button
            className="primary"
            onClick={() => {
              window.scrollTo(0, 0);
              cover(false);
              show("Import");
              warn("");
            }}
          >
            ↑ Import JSON
          </button>
        </div>
      </header>
      <main className="wrap">
        {intro && (
          <>
            <Introduction start={start} />
            <Boundary log={studioLog} />
            <Process />
          </>
        )}
        {["Timeline", "Report"].includes(pane) && !local && (
          <div
            className="actions switch"
            role="group"
            aria-label="Demo application"
          >
            <button aria-pressed={isStudio} onClick={() => start("studio")}>
              Kiln Studio
            </button>
            <button aria-pressed={!isStudio} onClick={() => start("brief")}>
              Fieldwork checkout
            </button>
          </div>
        )}

        <div id="desk" tabIndex={-1} className="between top">
          <div>
            <div className="kicker">
              {local
                ? "IndexedDB · Local review"
                : isStudio
                  ? "Synthetic demo / GPT-6.3 Astra + MCP"
                  : "Synthetic demo / Reviewed fixture"}
            </div>
            <h1 className="workspaceTitle">
              {pane === "Timeline"
                ? "Evidence timeline"
                : pane === "Import"
                  ? "Import requirements"
                  : pane === "Report"
                    ? "Delivery report"
                    : pane === "AI analysis"
                      ? "Astra analysis"
                      : pane === "Projects"
                        ? "Project workspace"
                        : "Agent tools"}
            </h1>
          </div>
          <div className="actions">
            {saved && (
              <button onClick={() => open(!local, local && !isStudio ? 1 : 0)}>
                {local ? "View demo" : "Open saved brief"}
              </button>
            )}
            {!local && (
              <a href={ci} target="_blank" rel="noreferrer">
                {log.run
                  ? "Actions run " + log.run + " ↗"
                  : "Local verification ↗"}
              </a>
            )}
          </div>
        </div>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        {pane === "Projects" ? (
          <Projects />
        ) : pane === "AI analysis" ? (
          <Lab
            receipts={receipts}
            load={(b) => {
              text(JSON.stringify(b, null, 2));
              show("Import");
              window.scrollTo(0, 0);
            }}
          />
        ) : pane === "Import" ? (
          <section className="box padded narrow">
            <h2>Bring a brief from your agent</h2>
            <p>
              Use synthetic or redacted data only. Imported records stay in this
              browser, on an origin shared with other Pages projects from this
              account. JSON cannot import approvals or test outcomes.
            </p>
            <div className="actions">
              <button onClick={() => text(JSON.stringify(demo, null, 2))}>
                Load example
              </button>
              <a href="./brief.json" download>
                Download example
              </a>
            </div>
            <label>
              Choose JSON
              <input
                type="file"
                accept=".json"
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  if (f) {
                    if (f.size > 100000) return warn("File exceeds 100 KB.");
                    text(await f.text());
                    warn("");
                  }
                }}
              />
            </label>
            <label>
              Or paste requirements
              <textarea
                value={input}
                maxLength={100000}
                rows={11}
                onChange={(e) => text(e.target.value)}
              />
            </label>
            <button
              className="primary"
              disabled={!ready || !input}
              onClick={importJSON}
            >
              Validate and save
            </button>
          </section>
        ) : pane === "Agent tools" ? (
          <section className="box padded narrow">
            <h2>Use your existing AI agent</h2>
            <p>
              Connect a supported local MCP client to the stdio server. No API
              key is needed for these tools. Your agent’s normal plan limits
              apply.
            </p>
            <pre>
              git clone {repo}.git{"\n"}cd proofship-demo{"\n"}npm ci --omit=dev
              --ignore-scripts{"\n"}npm run connect
            </pre>
            <h3>01 · Draft a brief</h3>
            <p>
              Node 24 and a ChatGPT-authenticated Codex client are needed for
              extraction. Run <code>npm run analyze -- studio media</code> with
              FFmpeg to reproduce the audio and frame pass. This uses your plan.
              The public demo needs no local setup.
            </p>
            <p>
              Invoke <code>$proofship-intake</code> with a redacted transcript.
              Copy the returned document into Import JSON. Review each proposed
              assertion.
            </p>
            <h3>02 · Inspect a result</h3>
            <p>
              Ask <code>$proofship-review</code> to compare REQ-02 across both
              builds. The server checks the screenshot digest before returning
              evidence.
            </p>
            <a href={repo}>Setup instructions and skill files ↗</a>
          </section>
        ) : pane === "Report" ? (
          <section className="box padded">
            <div className="between">
              <h2>{doc.project}</h2>
              <button onClick={() => window.print()}>Print / PDF</button>
              {local && saved && (
                <button
                  onClick={() =>
                    download("approved", { doc, history: saved.history })
                  }
                >
                  Export plan
                </button>
              )}
              <button
                onClick={() =>
                  download(
                    "proofship-report",
                    local
                      ? {
                          ...saved,
                          tests: doc.requirements.map(plan),
                          evidence: [],
                        }
                      : { doc, log },
                  )
                }
              >
                Export report
              </button>
            </div>
            <p>
              {local
                ? "Local plans only. No tests executed here. To verify, save the plan as .local/approved.json and run npm run verify:local from your checkout."
                : "Recorded Playwright results · Chromium " +
                  log.browser +
                  " · " +
                  new Date(log.at).toLocaleString()}
            </p>
            {doc.requirements.map((r, i) => (
              <button
                key={r.id}
                className="report"
                onClick={() => open(local, i)}
              >
                <span>
                  {r.id} · {stamp(r.second)}
                </span>
                <b>{r.title}</b>
                <span>{r.scope}</span>
                <strong>
                  {local
                    ? saved?.approved.includes(r.id)
                      ? "Approved · untested"
                      : "Pending"
                    : log.results
                        .filter((x) => x.id === r.id)
                        .map((x) => (x.passed ? "Passed" : "Failed"))
                        .join(" → ") || "Manual"}
                </strong>
              </button>
            ))}
            {!local && (
              <p>
                <a
                  href={isStudio ? "./studio-evidence.json" : "./evidence.json"}
                  download
                >
                  Download run manifest
                </a>{" "}
                ·{" "}
                <a href={repo + "/commit/" + log.commit}>
                  View source revision
                </a>
              </p>
            )}
            <ReportDetails doc={doc} log={log} local={local} saved={saved} />
          </section>
        ) : (
          <>
            <div className="summary between">
              <strong>{doc.project}</strong>
              {local ? (
                <span>
                  Local only · {saved?.approved.length} approved · No execution
                </span>
              ) : (
                <span>
                  {
                    log.results.filter(
                      (r) => r.build === "original" && !r.passed,
                    ).length
                  }{" "}
                  defects reproduced　/　
                  {
                    log.results.filter((r) => r.build === "patched" && r.passed)
                      .length
                  }{" "}
                  patched checks passed　/　1 manual
                </span>
              )}
            </div>
            <div className="desk">
              <aside className="box">
                <div className="caption between">
                  Requests <small>{doc.requirements.length}</small>
                </div>
                {doc.requirements.map((r, i) => (
                  <button
                    key={r.id}
                    onClick={() => {
                      warn("");
                      select(i);
                      if (i === index) seek();
                    }}
                    className="row"
                    aria-pressed={i === index}
                  >
                    <time>{stamp(r.second)}</time>
                    <span>
                      <b>{r.title}</b>
                      <small>{r.scope}</small>
                    </span>
                  </button>
                ))}
                {local && (
                  <div className="padded">
                    <button onClick={() => download("requirements", doc)}>
                      Export JSON
                    </button>
                    <button
                      onClick={async () => {
                        if (
                          confirm("Delete saved requirements and approvals?") &&
                          (await persist())
                        ) {
                          attach("");
                          open(false, isStudio ? 0 : 1);
                        }
                      }}
                    >
                      Delete local brief
                    </button>
                  </div>
                )}
              </aside>
              <section className="box">
                <div className="caption between">
                  Client recording{" "}
                  <small>
                    {local
                      ? "Session only"
                      : isStudio
                        ? "Synthetic · 00:28"
                        : "Synthetic · 00:35"}
                  </small>
                </div>
                {local && (
                  <label className="attach">
                    Attach a local video
                    <input
                      type="file"
                      accept="video/mp4,video/webm"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) {
                          if (
                            !["video/mp4", "video/webm"].includes(f.type) ||
                            f.size > 50000000
                          ) {
                            warn("Choose a trusted MP4 or WebM under 50 MB.");
                            return;
                          }
                          warn("");
                          attach(URL.createObjectURL(f));
                        }
                      }}
                    />
                  </label>
                )}
                {(!local || media) && (
                  <video
                    key={local ? media : target}
                    ref={video}
                    aria-label={doc.project + " recording"}
                    controls
                    playsInline
                    preload="metadata"
                    onLoadedMetadata={seek}
                    src={local ? media : undefined}
                  >
                    {!local && (
                      <>
                        {!isStudio && (
                          <source src="./brief.webm" type="video/webm" />
                        )}
                        <source
                          src={isStudio ? "./studio.mp4" : "./brief.mp4"}
                          type="video/mp4"
                        />
                      </>
                    )}
                    {!local && (
                      <track
                        kind="captions"
                        src={isStudio ? "./studio.vtt" : "./brief.vtt"}
                        label="English"
                        srcLang="en"
                        default
                      />
                    )}
                  </video>
                )}
                <div className="padded">
                  <div className="between">
                    <time>
                      {stamp(item.second)} / {item.id}
                    </time>
                    <small>
                      {item.inferred ? "Inferred suggestion" : "Source quote"}
                    </small>
                  </div>
                  <blockquote>“{item.quote}”</blockquote>
                  <div className="kicker">Acceptance criterion</div>
                  <p>{item.criterion}</p>
                </div>
              </section>
              <section className="box">
                <div className="caption between">
                  {local ? "Proposed plan" : "Browser evidence"}
                  <small>{local ? "Review" : "Playwright"}</small>
                </div>
                {runs.length ? (
                  <>
                    <div className="pair">
                      {runs.map((r) => (
                        <Proof key={r.file} r={r} />
                      ))}
                    </div>
                    <div className="note">
                      {item.check === "coupon"
                        ? "Screenshots show BAD. Each run also checked SAVE10. "
                        : ""}
                      Select a screenshot to enlarge it.
                    </div>
                  </>
                ) : (
                  <div className="padded">
                    <h2>{local ? "Not executed" : "Outside the agreement"}</h2>
                    <p>
                      {local
                        ? "Suggested operation · " + plan(item).operation
                        : isStudio
                          ? "The waitlist is new work. Confirm its rules before testing."
                          : "The shipping notification was added after checkout scope was agreed. Clarify the channel, trigger and budget before approval."}
                    </p>
                    {local && saved && (
                      <>
                        <p>
                          Approving this proposal records a local decision. It
                          cannot trigger public CI.
                        </p>
                        <button
                          className="primary"
                          onClick={() =>
                            persist({
                              ...saved,
                              history: record(
                                saved.doc,
                                saved.history || [],
                                item.id,
                                !approved,
                              ),
                              approved: approved
                                ? saved.approved.filter((id) => id !== item.id)
                                : [...saved.approved, item.id],
                            })
                          }
                        >
                          {approved ? "Reopen proposal" : "Approve proposal"}
                        </button>
                      </>
                    )}
                  </div>
                )}
              </section>
            </div>
          </>
        )}
        <footer className="between">
          <span>
            ProofShip ·{" "}
            {local
              ? "Browser storage only"
              : "Recorded verification · No live payments"}
          </span>
          {!intro && !local && <Feedback />}
          <a href={repo}>GitHub ↗</a>
        </footer>
      </main>
    </>
  );
}
const root = createRoot(document.getElementById("root")!);
root.render(<p>Loading evidence…</p>);
Promise.all(
  [
    "brief",
    "evidence",
    "studio",
    "studio-evidence",
    "studio-transcript",
    "studio-media",
    "brief-media",
  ].map((n) => fetch("./" + n + ".json").then((r) => r.json())),
)
  .then(async ([d, e, s, l, ...receipts]) => {
    for (const [doc, log, target] of [
      [d, e, "brief"],
      [s, l, "studio"],
    ]) {
      const data = brief.parse(doc);
      if (
        typeof log.commit !== "string" ||
        !/^([a-f0-9]{40}|local)$/.test(log.commit) ||
        !/^\d*$/.test(log.run)
      )
        throw Error("Invalid provenance");
      const bytes = new TextEncoder().encode(JSON.stringify(data));
      const hash = Array.from(
        new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)),
        (b) => b.toString(16).padStart(2, "0"),
      ).join("");
      if (
        log.target !== target ||
        log.digest !== hash ||
        l.commit !== e.commit ||
        l.run !== e.run
      )
        throw Error("Evidence mismatch");
      const expected = data.requirements.filter(
        (r) => plan(r).operation !== "manual",
      );
      if (log.results.length !== expected.length * 2)
        throw Error("Incomplete result");
      for (const item of expected)
        for (const build of ["original", "patched"]) {
          const v = log.results.find(
            (r: Result) => r.id === item.id && r.build === build,
          );
          if (
            !v ||
            v.operation !== item.check ||
            !/^[a-f0-9]{64}$/.test(v.sha256) ||
            typeof v.passed !== "boolean" ||
            v.file !==
              "proof/" +
                (target === "studio" ? "studio-" : "") +
                item.id +
                "-" +
                build +
                ".png"
          )
            throw Error("Invalid result");
        }
    }
    if (
      JSON.stringify(brief.parse(receipts[1].output)) !==
      JSON.stringify(brief.parse(s))
    )
      throw Error("Astra proposal mismatch");
    root.render(
      <App
        demo={brief.parse(d)}
        log={e}
        studio={brief.parse(s)}
        studioLog={l}
        receipts={receipts}
      />,
    );
  })
  .catch(() =>
    root.render(
      <p role="alert">
        Evidence is missing or inconsistent. Refresh to retry.
      </p>,
    ),
  );
