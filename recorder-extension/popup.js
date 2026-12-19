const $ = (id) => document.getElementById(id);
let tabId, status;
async function current() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id || !/^https?:\/\//.test(tab.url || ""))
    throw Error("Open your reviewed HTTP(S) staging page.");
  tabId = tab.id;
}
function show(s) {
  status = s;
  const active = !!s?.active,
    count = s?.recording?.events?.length || 0;
  $("start").disabled = active || !$("confirm").checked;
  $("stop").disabled = !active;
  $("export").disabled = active || count === 0;
  $("status").textContent =
    (active ? "Recording" : "Stopped") +
    " · " +
    count +
    " event(s)" +
    (s?.recording?.truncated ? " · limit reached" : "");
  $("events").replaceChildren();
  for (const e of s?.recording?.events || []) {
    const li = document.createElement("li");
    li.textContent = e.action + " · " + e.target;
    $("events").append(li);
  }
}
async function message(kind) {
  return chrome.tabs.sendMessage(tabId, { kind: "proofship:" + kind });
}
$("confirm").addEventListener("change", () => show(status));
$("start").addEventListener("click", async () => {
  try {
    await current();
    if (!$("confirm").checked)
      throw Error("Confirm an authorized staging page first.");
    await chrome.scripting.executeScript({
      target: { tabId },
      files: ["content.js"],
    });
    show(await message("start"));
  } catch (e) {
    $("status").textContent = e.message;
  }
});
$("stop").addEventListener("click", async () => {
  try {
    show(await message("stop"));
  } catch {
    show(undefined);
    $("status").textContent = "Recording ended when the page navigated.";
  }
});
$("export").addEventListener("click", () => {
  if (!status || status.active || !status.recording.events.length) return;
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(status.recording, null, 2)], {
      type: "application/json",
    }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = "proofship-recording.json";
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});
(async () => {
  try {
    await current();
    show(await message("status"));
  } catch {
    show(undefined);
  }
})();
