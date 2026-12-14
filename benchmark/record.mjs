// From lite/ on Windows. Fixtures use synthetic speech and fixed local test HTML.
import { execFileSync } from "node:child_process";
import { chromium } from "playwright";
import { mkdirSync, readFileSync } from "node:fs";
mkdirSync(".local/phase3", { recursive: true });
execFileSync("powershell.exe", [
  "-NoProfile",
  "-Command",
  `Add-Type -AssemblyName System.Speech
$s=New-Object System.Speech.Synthesis.SpeechSynthesizer
$s.SelectVoice("Microsoft Zira Desktop")
$i=0
foreach($line in (Get-Content -Raw -Encoding utf8 benchmark/labels.json|ConvertFrom-Json)){
$s.SetOutputToWaveFile("$pwd/.local/phase3/$i.wav")
$s.Speak($line[0])
$s.SetOutputToNull()
$i++
}
$s.Dispose()`,
]);
const b = await chromium.launch({ channel: "chrome" });
try {
  for (let i = 0; i < 5; i++) {
    const p = await b.newPage({ viewport: { width: 680, height: 704 } });
    const studio = [0, 1, 3].includes(i);
    await p.setContent(
      readFileSync(
        studio ? "tools/studio.html" : "tools/checkout.html",
        "utf8",
      ).replace("FIXED", String(i === 1)),
    );
    if (i === 0) await p.fill("#seats", "5");
    if (i === 1) await p.fill("#email", "");
    if (studio) await p.click("#reserve");
    if (i === 3) await p.click("#cancel");
    if (i === 2) {
      await p.click("#order");
      await p.click("#order");
    }
    await p
      .locator(["#count", "#contact", "#order", "#cancel", "section"][i])
      .evaluate((e) => (e.style.outline = "4px solid #234bd5"));
    const path = ".local/phase3/" + i;
    await p.screenshot({ path: path + ".png" });
    execFileSync("ffmpeg", [
      "-loglevel",
      "error",
      "-y",
      "-loop",
      "1",
      "-framerate",
      "6",
      "-i",
      path + ".png",
      "-i",
      path + ".wav",
      "-af",
      "apad",
      "-t",
      "7",
      "-threads",
      "2",
      "-c:v",
      "libx264",
      "-preset",
      "veryfast",
      "-pix_fmt",
      "yuv420p",
      "-c:a",
      "aac",
      "-movflags",
      "faststart",
      "benchmark/case" + i + ".mp4",
    ]);
    await p.close();
  }
} finally {
  await b.close();
}
