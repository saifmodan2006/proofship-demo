import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { writeFile } from "node:fs/promises";
import { regularFile, directory } from "./project.mjs";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
const exec = promisify(execFile);

// Silence boundaries are suggestions, not verified utterance timestamps.
export function candidateCues(duration, log) {
  if (!Number.isFinite(duration) || duration <= 1 || duration > 120)
    throw Error("Use a video between 1 and 120 seconds");
  const last = Math.min(110, Math.floor(duration - 1.01));
  const candidates = [
    0,
    ...Array.from(log.matchAll(/silence_end:\s*(\d+(?:\.\d+)?)/g), (m) =>
      Math.floor(Number(m[1])),
    ),
  ];
  if (candidates.length === 1)
    for (let t = 10; t <= last; t += 10) candidates.push(t);
  const out = [];
  for (const t of [...new Set(candidates)].sort((a, b) => a - b))
    if (t <= last && (!out.length || t - out.at(-1)[0] >= 3) && out.length < 12)
      out.push([t, ""]);
  return out;
}
export async function prepareVideo(path = ".local/custom.mp4") {
  await regularFile(path, 50_000_000);
  const { stdout } = await exec(
    "ffprobe",
    [
      "-v",
      "error",
      "-protocol_whitelist",
      "file,pipe",
      "-show_entries",
      "format=duration",
      "-of",
      "default=nokey=1:noprint_wrappers=1",
      path,
    ],
    { timeout: 15000, maxBuffer: 100000 },
  );
  const duration = Number(stdout.trim());
  if (!Number.isFinite(duration) || duration <= 1 || duration > 120)
    throw Error("Use a short synthetic MP4 under two minutes");
  const { stderr } = await exec(
    "ffmpeg",
    [
      "-nostdin",
      "-hide_banner",
      "-protocol_whitelist",
      "file,pipe",
      "-i",
      path,
      "-vn",
      "-af",
      "silencedetect=noise=-35dB:d=0.6",
      "-f",
      "null",
      "-",
    ],
    { timeout: 30000, maxBuffer: 500000 },
  );
  return candidateCues(duration, stderr);
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  try {
    if (
      process.env.CI ||
      process.argv.slice(2).join(" ") !== "--confirm-redacted"
    )
      throw Error(
        "Use --confirm-redacted with a trusted, redacted .local/custom.mp4",
      );
    await directory(".local");
    const cues = await prepareVideo();
    await writeFile(
      ".local/cues.proposed.json",
      JSON.stringify(cues, null, 2),
      { flag: "wx" },
    );
    console.log(
      "Generated candidate sample times in .local/cues.proposed.json. Review, adjust and save as .local/cues.json before running the signed-in AI analyzer. Blank strings are for media mode only.",
    );
  } catch (e) {
    console.error(e.message);
    process.exitCode = 1;
  }
}
