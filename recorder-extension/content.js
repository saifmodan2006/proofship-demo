(() => {
  // Single-document recording in an isolated world. No requests, storage or value capture.
  if (globalThis.__proofshipRecorderInstalled) return;
  globalThis.__proofshipRecorderInstalled = true;
  let active = false,
    events = [],
    truncated = false;
  const valid = /^[A-Za-z][A-Za-z0-9_-]{0,63}$/;
  function targetId(element) {
    if (!(element instanceof Element)) return null;
    const target = element.closest(
      "button[id], a[id], input[id], textarea[id], select[id], [role=button][id]",
    );
    if (
      !target ||
      !valid.test(target.id) ||
      document.querySelectorAll("#" + CSS.escape(target.id)).length !== 1
    )
      return null;
    if (
      target.matches(
        "input[type=password],input[type=hidden],input[type=file]",
      ) ||
      target.closest("[contenteditable=true]") ||
      /(?:password|passwd|secret|token|otp|card|cvv|credit|credential)/i.test(
        target.id,
      )
    )
      return null;
    return target.id;
  }
  function add(action, target) {
    if (!active || !target) return;
    const last = events.at(-1);
    if (
      action === "input" &&
      last?.action === "input" &&
      last.target === target
    )
      return;
    if (events.length >= 11) {
      truncated = true;
      active = false;
      return;
    }
    events.push({ action, target });
  }
  document.addEventListener(
    "click",
    (e) => {
      if (!active || !e.isTrusted) return;
      // Input focus clicks are not an acceptance action; input edits become blank placeholders.
      if (
        e.target instanceof Element &&
        e.target.closest(
          "input:not([type=button]):not([type=submit]),textarea,select",
        )
      )
        return;
      add("click", targetId(e.target));
    },
    true,
  );
  document.addEventListener(
    "input",
    (e) => {
      if (
        !active ||
        !e.isTrusted ||
        !(e.target instanceof Element) ||
        !e.target.matches(
          "input:not([type=checkbox]):not([type=radio]),textarea",
        )
      )
        return;
      add("input", targetId(e.target));
    },
    true,
  );
  chrome.runtime.onMessage.addListener((message, _sender, respond) => {
    if (message?.kind === "proofship:start") {
      active = true;
      events = [];
      truncated = false;
    } else if (message?.kind === "proofship:stop") active = false;
    else if (message?.kind !== "proofship:status") return;
    respond({
      active,
      recording: {
        version: 1,
        source: "proofship-recorder",
        truncated,
        events: events.map((e) => ({ ...e })),
      },
    });
  });
})();
