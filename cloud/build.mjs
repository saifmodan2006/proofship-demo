import { build } from "esbuild";
import { mkdir, cp } from "node:fs/promises";
await mkdir(".local/cloud/assets", { recursive: true });
await cp("cloud/public", ".local/cloud/assets", { recursive: true });
await build({
  entryPoints: ["cloud/worker.mjs"],
  outfile: ".local/cloud/worker.mjs",
  bundle: true,
  format: "esm",
  platform: "browser",
  target: "es2022",
  minify: true,
});
