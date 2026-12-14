import { build } from "esbuild";
import { cp, mkdir } from "node:fs/promises";
await mkdir("dist", { recursive: true });
await cp("public", "dist", { recursive: true });
await build({
  entryPoints: ["src/main.tsx", "src/style.css"],
  outdir: "dist",
  minify: true,
  bundle: true,
  format: "esm",
  target: "es2022",
  logLevel: "info",
});
