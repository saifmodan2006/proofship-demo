import { normalize } from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
const exe = process.platform === "win32" ? "codex.exe" : "codex";
const path = fileURLToPath(new URL("./mcp.mjs", import.meta.url));
try {
  const config = JSON.parse(
    execFileSync(exe, ["mcp", "get", "proofship", "--json"], {
      stdio: ["ignore", "pipe", "ignore"],
    }),
  );
  if (config.transport?.args?.some((arg) => normalize(arg) === path))
    console.log("ProofShip is already registered.");
  else {
    console.error(
      "ProofShip exists at a different location. Inspect with codex mcp get proofship.",
    );
    process.exitCode = 1;
  }
} catch (e) {
  if (e.status !== 1) throw e;
  execFileSync(exe, ["mcp", "add", "proofship", "--", process.execPath, path], {
    stdio: "inherit",
  });
}
