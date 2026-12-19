import { encryptBackup, decryptBackup } from "./backup.js";
const $ = (id) => document.getElementById(id);
let user,
  workspace,
  project,
  workspaces = [],
  busy = false;
const msg = (text) => ($("message").textContent = text);
const check = (condition, error) => {
  if (!condition) throw Error(error);
};
const api = async (path, method = "GET", data) => {
  const r = await fetch("/api/" + path, {
    method,
    headers: data === undefined ? {} : { "Content-Type": "application/json" },
    ...(data === undefined ? {} : { body: JSON.stringify(data) }),
  });
  const result = await r.json();
  if (!r.ok) throw Error(result.error || "Request failed");
  return result;
};
function action(id, fn, event = "click") {
  $(id).addEventListener(event, async (e) => {
    e.preventDefault();
    if (busy) return;
    busy = true;
    msg("");
    try {
      await fn(e);
    } catch (err) {
      msg(err.message || "Action failed");
    } finally {
      busy = false;
    }
  });
}
function listButton(parent, text, selected, fn) {
  const b = document.createElement("button");
  b.className = "item";
  b.textContent = text;
  b.setAttribute("aria-pressed", String(selected));
  parent.append(b);
  b.addEventListener("click", async () => {
    if (busy) return;
    busy = true;
    try {
      msg("");
      await fn();
    } catch (e) {
      msg(e.message);
    } finally {
      busy = false;
    }
  });
}
const clearProject = () => {
  project = null;
  $("editor").hidden = true;
  $("plan").value = "";
  $("projectTitle").textContent = "";
  $("reportFile").value = "";
  $("reportStatus").textContent = "No current report.";
  $("reportDetails").textContent = "";
};
const resetWorkspace = () => {
  workspace = null;
  clearProject();
  $("workspace").hidden = true;
  $("ownerPanel").hidden = true;
  $("members").replaceChildren();
  $("events").replaceChildren();
};
function download(value, name) {
  const url = URL.createObjectURL(
    new Blob(
      [typeof value === "string" ? value : JSON.stringify(value, null, 2)],
      { type: "application/json" },
    ),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function renderWorkspaces() {
  $("workspaces").replaceChildren();
  for (const w of workspaces)
    listButton(
      $("workspaces"),
      w.name + " · " + w.role,
      w.id === workspace?.id,
      () => loadWorkspace(w.id),
    );
  if (!workspaces.length) $("workspaces").textContent = "No workspaces yet.";
}
async function refreshWorkspaces(selected) {
  workspaces = (await api("workspaces")).workspaces;
  if (selected && workspaces.some((w) => w.id === selected))
    await loadWorkspace(selected);
  else if (workspace && workspaces.some((w) => w.id === workspace.id))
    await loadWorkspace(workspace.id);
  else {
    resetWorkspace();
    renderWorkspaces();
  }
}
async function loadWorkspace(id) {
  resetWorkspace();
  const r = await api("workspaces/" + id);
  workspace = r.workspace;
  renderWorkspaces();
  $("workspace").hidden = false;
  $("workspaceTitle").textContent = workspace.name;
  $("workspaceRole").textContent = workspace.role;
  $("newProject").disabled = workspace.role === "viewer";
  $("ownerPanel").hidden = workspace.role !== "owner";
  await listProjects(r.projects);
  if (workspace.role === "owner") await loadMembers();
}
async function listProjects(rows) {
  $("projectList").replaceChildren();
  for (const p of rows)
    listButton(
      $("projectList"),
      p.name + " · r" + p.revision,
      p.id === project?.id,
      () => loadProject(p.id),
    );
  if (!rows.length) $("projectList").textContent = "No projects yet.";
}
async function reloadProjects(selected) {
  const r = await api("workspaces/" + workspace.id);
  await listProjects(r.projects);
  if (selected) await loadProject(selected);
  else clearProject();
}
function renderReport(r) {
  $("reportStatus").textContent = r
    ? r.decision.status === "review-ready"
      ? "Ready for human review"
      : "Blocked"
    : "No report for this revision.";
  $("reportDetails").textContent = r
    ? "Candidate: " +
      r.review.candidateCommit.slice(0, 12) +
      " · " +
      r.shipwitness.summary.results
        .map((x) => x.id + ": " + x.status)
        .join(", ") +
      (r.decision.reasons.length ? " · " + r.decision.reasons.join("; ") : "")
    : "";
}
async function loadProject(id) {
  project = await api("workspaces/" + workspace.id + "/projects/" + id);
  const p = JSON.parse(project.plan);
  $("editor").hidden = false;
  $("projectTitle").textContent = p.project + " · revision " + project.revision;
  $("plan").value = project.plan;
  $("plan").readOnly = workspace.role === "viewer";
  $("save").disabled = workspace.role === "viewer";
  $("deleteProject").disabled = workspace.role !== "owner";
  $("reportLabel").hidden = workspace.role === "viewer";
  $("importPlanLabel").hidden = workspace.role === "viewer";
  renderReport(project.report);
  for (const b of $("projectList").querySelectorAll("button"))
    b.setAttribute(
      "aria-pressed",
      String(b.textContent === p.project + " · r" + project.revision),
    );
}
async function loadMembers() {
  $("members").replaceChildren();
  for (const m of (await api("workspaces/" + workspace.id + "/members"))
    .members) {
    const li = document.createElement("li");
    li.textContent = m.login + " · " + m.id + " · " + m.role + " ";
    if (m.role !== "owner") {
      const b = document.createElement("button");
      b.textContent = "Remove";
      b.addEventListener("click", async () => {
        if (busy || !confirm("Remove access for " + m.login + "?")) return;
        busy = true;
        try {
          await api("workspaces/" + workspace.id + "/members", "DELETE", {
            accountId: m.id,
          });
          await loadMembers();
        } catch (e) {
          msg(e.message);
        } finally {
          busy = false;
        }
      });
      li.append(b);
    }
    $("members").append(li);
  }
}
action(
  "createWorkspace",
  async () => {
    const w = await api("workspaces", "POST", {
      name: $("workspaceName").value,
    });
    $("workspaceName").value = "";
    await refreshWorkspaces(w.id);
  },
  "submit",
);
action("newProject", async () => {
  const p = {
    version: 1,
    project: "New project",
    viewport: { width: 375, height: 690 },
    cases: [
      {
        id: "REQ-01",
        title: "Verify status",
        steps: [{ action: "assertVisible", target: "status", expected: true }],
      },
    ],
  };
  const r = await api("workspaces/" + workspace.id + "/projects", "POST", {
    plan: JSON.stringify(p, null, 2) + "\n",
  });
  await reloadProjects(r.id);
});
action("save", async () => {
  await api("workspaces/" + workspace.id + "/projects/" + project.id, "PUT", {
    plan: $("plan").value,
    revision: project.revision,
  });
  await reloadProjects(project.id);
  msg("Revision saved. Previous report is no longer current.");
});
action(
  "importPlan",
  async () => {
    const f = $("importPlan").files?.[0];
    if (!f) return;
    check(f.size <= 32000, "Cloud plan limit is 32 KB");
    $("plan").value = await f.text();
    $("importPlan").value = "";
    msg("Draft loaded. Review before saving.");
  },
  "change",
);
action("exportPlan", async () => download(project.plan, "plan.json"));
action(
  "reportFile",
  async () => {
    const f = $("reportFile").files?.[0];
    if (!f) return;
    check(f.size <= 150000, "Combined metadata cannot exceed 150 KB");
    check(
      $("plan").value === project.plan,
      "Save or discard the plan draft before importing evidence.",
    );
    const report = JSON.parse(await f.text());
    await api(
      "workspaces/" + workspace.id + "/projects/" + project.id,
      "POST",
      { revision: project.revision, report },
    );
    $("reportFile").value = "";
    await loadProject(project.id);
    msg("Combined metadata validated; human release review required.");
  },
  "change",
);
action("deleteProject", async () => {
  if (
    !confirm(
      "Delete this project and its report for everyone in this workspace?",
    )
  )
    return;
  await api(
    "workspaces/" + workspace.id + "/projects/" + project.id,
    "DELETE",
    { revision: project.revision },
  );
  await reloadProjects();
  msg("Project deleted.");
});
action(
  "grant",
  async () => {
    await api("workspaces/" + workspace.id + "/members", "POST", {
      accountId: $("memberId").value,
      role: $("memberRole").value,
    });
    $("memberId").value = "";
    await loadMembers();
  },
  "submit",
);
action("loadEvents", async () => {
  $("events").replaceChildren();
  for (const e of (await api("workspaces/" + workspace.id + "/events"))
    .events) {
    const li = document.createElement("li");
    li.textContent =
      new Date(e.created_at).toLocaleString() +
      " · " +
      e.action +
      " · actor " +
      e.actor;
    $("events").append(li);
  }
});
action(
  "backup",
  async () => {
    const pw = $("backupPassword").value;
    $("backupPassword").value = "";
    const data = await api("workspaces/" + workspace.id + "/backup");
    download(await encryptBackup(data, pw), "proofship-plan-backup.json");
    msg("Encrypted plan backup downloaded. Keep the passphrase separate.");
  },
  "submit",
);
action(
  "restore",
  async () => {
    const f = $("backupFile").files?.[0],
      pw = $("restorePassword").value;
    $("restorePassword").value = "";
    check(
      f && f.size <= 2400000,
      "Choose a valid encrypted backup no larger than 2.4 MB",
    );
    const data = await decryptBackup(JSON.parse(await f.text()), pw);
    const r = await api("restore", "POST", data);
    $("backupFile").value = "";
    await refreshWorkspaces(r.id);
    msg("Plans restored into a new private workspace.");
  },
  "submit",
);
action("deleteWorkspace", async () => {
  if (
    !confirm(
      "Permanently delete this workspace, all projects, memberships and reports?",
    )
  )
    return;
  await api("workspaces/" + workspace.id, "DELETE", {});
  resetWorkspace();
  await refreshWorkspaces();
  msg("Workspace deleted.");
});
action(
  "feedback",
  async () => {
    await api("feedback", "POST", {
      consent: $("consent").checked,
      score: Number($("score").value),
      outcome: $("outcome").value,
    });
    $("consent").checked = false;
    msg("Feedback saved. Thank you.");
  },
  "submit",
);
action("removeFeedback", async () => {
  await api("feedback", "DELETE", {});
  msg("Saved feedback removed.");
});
action("deleteAccount", async () => {
  if (
    !confirm(
      "Delete your pilot account and all access, sessions and feedback? You must first delete owned workspaces.",
    )
  )
    return;
  const r = await fetch("/api/account/delete", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ confirm: "delete-my-pilot-account" }),
  });
  if (!r.ok) throw Error((await r.json()).error);
  location.assign("/");
});
$("revokeAll").addEventListener("submit", (e) => {
  if (!confirm("Sign out every ProofShip session?")) e.preventDefault();
});
(async () => {
  try {
    const s = await api("session");
    user = s.user;
    $("login").hidden = !!user;
    $("app").hidden = !user;
    $("account").hidden = !user;
    if (user) {
      $("identity").textContent = user.login;
      $("accountId").textContent = user.id;
      $("quota").textContent =
        s.limits.workspaces +
        " workspaces · " +
        s.limits.projects +
        " projects per workspace · " +
        s.limits.members +
        " members";
      await refreshWorkspaces();
    } else if (location.search.includes("auth="))
      msg(
        "Sign-in was not completed. Confirm your GitHub account has a pilot invitation.",
      );
  } catch (e) {
    msg(e.message);
  }
})();
