import { useEffect, useState } from "react";
import { projectPlan, type ProjectPlan, type ProjectStep } from "./project.ts";
import { recordingDraft, hasRecordingPlaceholder } from "./recorder.ts";
const actions = [
  "click",
  "fill",
  "assertText",
  "assertValue",
  "assertVisible",
  "assertEnabled",
  "assertNoOverflow",
] as const;
type Action = (typeof actions)[number];
function makeStep(action: Action, old?: ProjectStep): ProjectStep {
  const target = old && "target" in old ? old.target : "status";
  switch (action) {
    case "click":
      return { action, target };
    case "fill":
      return { action, target, value: old && "value" in old ? old.value : "" };
    case "assertText":
    case "assertValue":
      return {
        action,
        target,
        expected:
          old && "expected" in old && typeof old.expected === "string"
            ? old.expected
            : "",
      };
    case "assertVisible":
    case "assertEnabled":
      return {
        action,
        target,
        expected:
          old && "expected" in old && typeof old.expected === "boolean"
            ? old.expected
            : true,
      };
    case "assertNoOverflow":
      return { action };
  }
}
export function VisualEditor({
  source,
  onApply,
}: {
  source: string;
  onApply: (s: string) => void;
}) {
  const [draft, setDraft] = useState<ProjectPlan>(() => JSON.parse(source));
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  useEffect(() => {
    setDraft(JSON.parse(source));
    setError("");
    setNotice("");
  }, [source]);
  function editCase(
    index: number,
    changes: Partial<ProjectPlan["cases"][number]>,
  ) {
    setDraft((p) => ({
      ...p,
      cases: p.cases.map((c, i) => (i === index ? { ...c, ...changes } : c)),
    }));
  }
  function editStep(ci: number, si: number, next: ProjectStep) {
    editCase(ci, {
      steps: draft.cases[ci].steps.map((s, i) => (i === si ? next : s)),
    });
  }
  function addCase() {
    if (draft.cases.length >= 20) return;
    let n = 1;
    while (
      draft.cases.some(
        (c) =>
          c.id.toLowerCase() ===
          ("REQ-" + String(n).padStart(2, "0")).toLowerCase(),
      )
    )
      n++;
    setDraft((p) => ({
      ...p,
      cases: [
        ...p.cases,
        {
          id: "REQ-" + String(n).padStart(2, "0"),
          title: "New requirement",
          steps: [
            { action: "assertVisible", target: "status", expected: true },
          ],
        },
      ],
    }));
  }
  async function importRecording(f?: File) {
    if (!f) return;
    try {
      if (f.size > 100000) throw Error("Recording exceeds 100 KB.");
      const data = JSON.parse(await f.text());
      setDraft(recordingDraft(draft, data));
      setNotice(
        "Journey imported as a draft. Edit input values and replace the final placeholder with a real expected outcome.",
      );
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Invalid recording.");
    }
  }
  function apply() {
    const parsed = projectPlan.safeParse(draft);
    if (!parsed.success) {
      setError(
        parsed.error.issues[0].message +
          " · " +
          parsed.error.issues[0].path.join("."),
      );
      return;
    }
    if (hasRecordingPlaceholder(parsed.data)) {
      setError(
        "Replace every recording outcome placeholder with a real assertion target before applying.",
      );
      return;
    }
    setError("");
    onApply(JSON.stringify(parsed.data, null, 2) + "\n");
    setNotice("Plan updated. Review it before export.");
  }
  return (
    <div className="visualEditor">
      <div className="between">
        <h3>Visual test builder</h3>
        <button onClick={addCase} disabled={draft.cases.length >= 20}>
          Add test case
        </button>
      </div>
      <div className="editorGrid">
        <label>
          Project name
          <input
            value={draft.project}
            maxLength={80}
            onChange={(e) =>
              setDraft((p) => ({ ...p, project: e.target.value }))
            }
          />
        </label>
        <label>
          Candidate Git commit (optional)
          <input
            value={draft.candidateCommit || ""}
            maxLength={40}
            placeholder="40-character Git SHA"
            onChange={(e) =>
              setDraft((p) => ({
                ...p,
                candidateCommit: e.target.value || undefined,
              }))
            }
          />
        </label>
        <label>
          Viewport width
          <input
            type="number"
            min={320}
            max={1920}
            value={draft.viewport.width}
            onChange={(e) =>
              setDraft((p) => ({
                ...p,
                viewport: { ...p.viewport, width: Number(e.target.value) },
              }))
            }
          />
        </label>
        <label>
          Viewport height
          <input
            type="number"
            min={400}
            max={1080}
            value={draft.viewport.height}
            onChange={(e) =>
              setDraft((p) => ({
                ...p,
                viewport: { ...p.viewport, height: Number(e.target.value) },
              }))
            }
          />
        </label>
      </div>
      <label>
        Import recorded journey
        <input
          type="file"
          accept=".json"
          onChange={(e) => void importRecording(e.target.files?.[0])}
        />
      </label>
      <p>
        <a href="./proofship-recorder.zip" download>
          Download Chrome recorder (unpacked extension)
        </a>{" "}
        · Records control IDs, never input values.
      </p>
      {draft.cases.map((c, ci) => (
        <article key={ci} className="editorCase">
          <div className="between">
            <h4>Test {ci + 1}</h4>
            <button
              disabled={draft.cases.length <= 1}
              onClick={() =>
                setDraft((p) => ({
                  ...p,
                  cases: p.cases.filter((_, i) => i !== ci),
                }))
              }
            >
              Remove test {ci + 1}
            </button>
          </div>
          <div className="editorGrid">
            <label>
              Case {ci + 1} ID
              <input
                maxLength={64}
                value={c.id}
                onChange={(e) => editCase(ci, { id: e.target.value })}
              />
            </label>
            <label>
              Case {ci + 1} title
              <input
                maxLength={120}
                value={c.title}
                onChange={(e) => editCase(ci, { title: e.target.value })}
              />
            </label>
          </div>
          {c.steps.map((s, si) => (
            <div className="editorStep" key={si}>
              <div className="between">
                <strong>Step {si + 1}</strong>
                <div className="actions">
                  <button
                    disabled={si === 0}
                    aria-label={
                      "Move test " + (ci + 1) + " step " + (si + 1) + " up"
                    }
                    onClick={() => {
                      const next = [...c.steps];
                      [next[si - 1], next[si]] = [next[si], next[si - 1]];
                      editCase(ci, { steps: next });
                    }}
                  >
                    ↑
                  </button>
                  <button
                    disabled={si === c.steps.length - 1}
                    aria-label={
                      "Move test " + (ci + 1) + " step " + (si + 1) + " down"
                    }
                    onClick={() => {
                      const next = [...c.steps];
                      [next[si], next[si + 1]] = [next[si + 1], next[si]];
                      editCase(ci, { steps: next });
                    }}
                  >
                    ↓
                  </button>
                  <button
                    disabled={c.steps.length === 1}
                    aria-label={"Remove test " + (ci + 1) + " step " + (si + 1)}
                    onClick={() =>
                      editCase(ci, {
                        steps: c.steps.filter((_, i) => i !== si),
                      })
                    }
                  >
                    Remove
                  </button>
                </div>
              </div>
              <div className="editorGrid">
                <label>
                  Action ({ci + 1}.{si + 1})
                  <select
                    value={s.action}
                    onChange={(e) =>
                      editStep(ci, si, makeStep(e.target.value as Action, s))
                    }
                  >
                    {actions.map((a) => (
                      <option key={a}>{a}</option>
                    ))}
                  </select>
                </label>
                {"target" in s && (
                  <label>
                    Element ID ({ci + 1}.{si + 1})
                    <input
                      value={s.target}
                      maxLength={64}
                      onChange={(e) =>
                        editStep(ci, si, { ...s, target: e.target.value })
                      }
                    />
                  </label>
                )}
                {"value" in s && (
                  <label>
                    Synthetic value ({ci + 1}.{si + 1})
                    <input
                      value={s.value}
                      maxLength={1000}
                      onChange={(e) =>
                        editStep(ci, si, { ...s, value: e.target.value })
                      }
                    />
                  </label>
                )}
                {"expected" in s &&
                  (typeof s.expected === "boolean" ? (
                    <label>
                      Expected ({ci + 1}.{si + 1})
                      <select
                        value={String(s.expected)}
                        onChange={(e) =>
                          editStep(ci, si, {
                            ...s,
                            expected: e.target.value === "true",
                          } as ProjectStep)
                        }
                      >
                        <option value="true">True</option>
                        <option value="false">False</option>
                      </select>
                    </label>
                  ) : (
                    <label>
                      Expected text/value ({ci + 1}.{si + 1})
                      <input
                        value={s.expected}
                        maxLength={1000}
                        onChange={(e) =>
                          editStep(ci, si, {
                            ...s,
                            expected: e.target.value,
                          } as ProjectStep)
                        }
                      />
                    </label>
                  ))}
              </div>
            </div>
          ))}
          <button
            disabled={c.steps.length >= 12}
            onClick={() =>
              editCase(ci, {
                steps: [
                  ...c.steps,
                  { action: "assertVisible", target: "status", expected: true },
                ],
              })
            }
          >
            Add step to test {ci + 1}
          </button>
        </article>
      ))}
      <button className="primary" onClick={apply}>
        Apply visual changes
      </button>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {notice && <p role="status">{notice}</p>}
    </div>
  );
}
