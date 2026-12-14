// Explicit opt-in for ten runs against the user's existing plan. Never run by CI.
import { spawnSync } from "node:child_process";
import { existsSync, copyFileSync } from "node:fs";
if (process.env.CI || process.argv[2] !== "--use-plan")
  throw Error("Requires a local, signed-in Codex session and --use-plan");
for (let i = 0; i < 5; i++)
  for (const mode of i % 2
    ? ["media", "transcript"]
    : ["transcript", "media"]) {
    const path = "case" + i + "-" + mode + ".json";
    if (existsSync("benchmark/" + path)) continue;
    const r = spawnSync(
      process.execPath,
      ["tools/analyze.mjs", "case" + i, mode],
      { stdio: "inherit", timeout: 250000 },
    );
    if (r.status !== 0) {
      console.error("Run failed", path);
      process.exit(1);
    }
    copyFileSync(".local/" + path, "benchmark/" + path);
  }
