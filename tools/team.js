const $ = (id) => document.getElementById(id);
let current = [],
  selected = "";
async function api(path, method = "GET", data) {
  const res = await fetch("/api/" + path, {
    method,
    headers: data !== undefined ? { "Content-Type": "application/json" } : {},
    ...(data !== undefined ? { body: JSON.stringify(data) } : {}),
  });
  const result = await res.json();
  if (!res.ok) throw Error(result.error);
  return result;
}
function action(id, fn) {
  $(id).addEventListener("click", async () => {
    try {
      $("message").textContent = "";
      await fn();
    } catch (e) {
      $("message").textContent = e.message;
    }
  });
}
const creds = () => ({
  username: $("username").value,
  password: $("password").value,
});
async function session() {
  const { user, setupRequired } = await api("session");
  $("auth").hidden = !!user;
  $("workspace").hidden = !user;
  $("logout").hidden = !user;
  $("setup").hidden = !setupRequired;
  if (user) {
    $("welcome").textContent = "Signed in as " + user.username;
    $("admin").hidden = !user.admin;
    await projects();
  } else {
    $("plan").value = "";
    $("inviteOutput").textContent = "";
    $("memberName").value = "";
    $("members").replaceChildren();
  }
}
async function projects() {
  current = (await api("projects")).projects;
  $("projects").replaceChildren();
  for (const p of current) {
    const option = document.createElement("option");
    option.value = p.id;
    option.textContent = JSON.parse(p.plan).project + " · " + p.role;
    $("projects").append(option);
  }
  if (!current.some((p) => p.id === selected)) selected = current[0]?.id || "";
  $("projects").value = selected;
  await open();
}
async function open() {
  const p = current.find((p) => p.id === selected);
  $("editor").hidden = !p;
  if (!p) return;
  $("plan").value = p.plan;
  $("plan").readOnly = p.role === "viewer";
  $("save").disabled = p.role === "viewer";
  $("delete").disabled = p.role !== "owner";
  $("access").textContent = p.role;
  $("sharing").hidden = p.role !== "owner";
  $("members").replaceChildren();
  if (p.role === "owner")
    for (const m of (await api("projects/" + p.id + "/members")).members) {
      const li = document.createElement("li");
      li.textContent = m.username + " · " + m.role;
      $("members").append(li);
    }
}
$("projects").addEventListener("change", () => {
  selected = $("projects").value;
  open().catch((e) => ($("message").textContent = e.message));
});
action("login", async () => {
  await api("login", "POST", creds());
  $("password").value = "";
  await session();
});
for (const [id, path] of [
  ["setup", "setup"],
  ["register", "register"],
])
  action(id, async () => {
    await api(path, "POST", { ...creds(), token: $("registration").value });
    $("password").value = "";
    $("registration").value = "";
    await session();
  });
action("logout", async () => {
  await api("logout", "POST", {});
  selected = "";
  current = [];
  await session();
});
action("invite", async () => {
  const i = await api("invites", "POST", { username: $("inviteName").value });
  $("inviteOutput").textContent = i.username + " · token (15 min): " + i.token;
});
action("new", async () => {
  const plan =
    JSON.stringify(
      {
        version: 1,
        project: "New project",
        viewport: { width: 375, height: 690 },
        cases: [
          {
            id: "REQ-01",
            title: "Verify visible status",
            steps: [
              { action: "assertVisible", target: "status", expected: true },
            ],
          },
        ],
      },
      null,
      2,
    ) + "\n";
  selected = (await api("projects", "POST", { plan })).id;
  await projects();
});
action("save", async () => {
  await api("projects/" + selected, "PUT", {
    plan: $("plan").value,
    revision: current.find((p) => p.id === selected).revision,
  });
  await projects();
  $("message").textContent = "Saved";
});
action("download", async () => {
  const a = document.createElement("a"),
    url = URL.createObjectURL(
      new Blob([$("plan").value], { type: "application/json" }),
    );
  a.href = url;
  a.download = "plan.json";
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});
action("delete", async () => {
  if (confirm("Delete this project for all members?")) {
    await api("projects/" + selected, "DELETE", {});
    selected = "";
    await projects();
  }
});
action("share", async () => {
  await api("projects/" + selected + "/members", "POST", {
    username: $("memberName").value,
    role: $("memberRole").value,
  });
  await open();
});
action("revoke", async () => {
  await api("projects/" + selected + "/members", "DELETE", {
    username: $("memberName").value,
  });
  await open();
});
session().catch((e) => ($("message").textContent = e.message));
