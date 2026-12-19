import { packRecorder } from "./pack-recorder.mjs";
import { build } from "esbuild";
import { cp, mkdir } from "node:fs/promises";
await mkdir("dist", { recursive: true });
// Publish only the reviewed assets, never an arbitrary working folder.
for (const asset of [
  "index.html",
  "mark.svg",
  "share.png",
  "brief.json",
  "brief.mp4",
  "brief.vtt",
  "brief.webm",
  "studio.json",
  "studio.mp4",
  "studio.vtt",
  "brief-media.json",
  "studio-media.json",
  "studio-transcript.json",
]) {
  await cp("public/" + asset, "dist/" + asset);
}
await build({
  entryPoints: ["src/main.tsx", "src/style.css"],
  outdir: "dist",
  minify: true,
  bundle: true,
  format: "esm",
  target: "es2022",
  logLevel: "info",
});

await packRecorder();
