import { chromium } from "playwright";
import { createServer } from "node:http";
import { readFile, mkdir } from "node:fs/promises";
import assert from "node:assert/strict";
await mkdir(".local", { recursive: true });
const server = createServer(async (req, res) => {
  try {
    const file = req.url === "/" ? "index.html" : req.url.slice(1);
    if (
      !/^(proof\/)?[\w.-]+\.(png|html|js|css|mp4|webm|vtt|svg|json)$/.test(file)
    )
      throw Error();
    const data = await readFile("dist/" + file);
    const type = {
      html: "text/html",
      js: "text/javascript",
      css: "text/css",
      mp4: "video/mp4",
      webm: "video/webm",
      png: "image/png",
      vtt: "text/vtt",
      json: "application/json",
      svg: "image/svg+xml",
    }[file.split(".").pop()];
    const range = req.headers.range?.match(/^bytes=(\d+)-/);
    if (range) {
      const start = Number(range[1]);
      res.writeHead(206, {
        "Content-Type": type,
        "Accept-Ranges": "bytes",
        "Content-Length": data.length - start,
        "Content-Range":
          "bytes " + start + "-" + (data.length - 1) + "/" + data.length,
      });
      res.end(data.subarray(start));
    } else {
      res.writeHead(200, {
        "Content-Type": type,
        "Accept-Ranges": "bytes",
        "Content-Length": data.length,
      });
      res.end(data);
    }
  } catch {
    res.writeHead(404);
    res.end();
  }
});
await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
const browser = await chromium.launch(
  process.platform === "win32" || process.env.PROOFSHIP_CHROME === "1"
    ? { channel: "chrome" }
    : {},
);
try {
  const errors = [];
  const page = await browser.newPage({
    viewport: { width: 1440, height: 1000 },
  });
  page.on("pageerror", (err) => errors.push(err.message));
  page.setDefaultTimeout(12000);
  await page.goto(
    process.env.PUBLIC_SMOKE || "http://127.0.0.1:" + server.address().port,
  );
  await page.locator(".shot img").last().waitFor();
  assert.equal(await page.locator(".fail").count(), 1);
  assert.equal(await page.locator(".pass").count(), 1);
  async function verifyTime(expected) {
    const video = page.locator("video");
    for (let n = 0; n < 100; n++) {
      const ready = await video.evaluate(
        (v, t) =>
          v.readyState >= 2 && !v.seeking && Math.abs(v.currentTime - t) < 0.08,
        expected,
      );
      if (ready) return;
      await page.waitForTimeout(100);
    }
    throw Error("Seek to " + expected + " did not finish");
  }
  await verifyTime(7.25);
  await page.screenshot({ path: ".local/desktop.png" });
  await page.locator(".row").nth(2).click();
  await verifyTime(14.25);
  await page.locator(".row").last().click();
  await page.getByText("Outside the agreement").waitFor();
  const click = (name) =>
    page.getByRole("button", { name, exact: true }).click();
  await click("Kiln Studio");
  await verifyTime(0.25);
  await page.locator(".shot img").last().waitFor();
  assert.equal(await page.locator(".row").count(), 4);
  await page.locator(".row").nth(2).click();
  await verifyTime(14.25);
  await click("Fieldwork checkout");
  for (const width of [375, 768, 1280]) {
    await page.setViewportSize({ width, height: 850 });
    for (const tab of [
      "Report",
      "AI analysis",
      "Agent tools",
      "↑ Import JSON",
      "Timeline",
    ]) {
      await click(tab);
      assert.ok(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        tab + " " + width,
      );
    }
  }
  await click("↑ Import JSON");
  await page.locator("textarea").fill('{"status":"Passed"}');
  await click("Validate and save");
  await page.getByRole("alert").waitFor();
  await click("Load example");
  await click("Validate and save");
  await click("Approve proposal");
  await page.getByText("Reopen proposal").waitFor();
  await page.reload();
  await click("Open saved brief");
  await page.getByText("Reopen proposal").waitFor();
  assert.equal(await page.locator(".pass").count(), 0);
  page.once("dialog", (d) => d.accept());
  await click("Delete local brief");
  await page.locator(".shot").last().waitFor();
  await click("AI analysis");
  await click("Studio media");
  await click("Review as new import");
  await click("Validate and save");
  await click("Approve proposal");
  await click("Reopen proposal");
  await click("Approve proposal");
  await click("Report");
  const [planFile] = await Promise.all([
    page.waitForEvent("download"),
    click("Export plan"),
  ]);
  await planFile.saveAs(".local/smoke-plan.json");
  const packet = JSON.parse(await readFile(".local/smoke-plan.json", "utf8"));
  assert.deepEqual(
    packet.history.map((h) => h.approved),
    [true, false, true],
  );
  assert.equal(packet.doc.requirements[0].check, "capacity");
  const [json] = await Promise.all([
    page.waitForEvent("download"),
    click("Export report"),
  ]);
  assert.deepEqual(
    JSON.parse(await readFile(await json.path(), "utf8")).evidence,
    [],
  );
  assert.equal(await page.locator("img:not([alt])").count(), 0);
  assert.deepEqual(errors, []);
  console.log(
    "Playback interface, provenance, viewports, rejection, IndexedDB approval, reload and removal passed",
  );
} finally {
  await browser.close();
  server.close();
}
