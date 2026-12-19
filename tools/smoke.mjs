import axe from "axe-core";
import { createHash, randomUUID } from "node:crypto";
import { reviewDecision } from "../src/release.ts";
import { launchBrowser } from "./browser.mjs";
import { runProject } from "./project.mjs";
import { join } from "node:path";
import { createServer } from "node:http";
import { readFile, mkdir } from "node:fs/promises";
import assert from "node:assert/strict";
await mkdir(".local", { recursive: true });
const server = createServer(async (req, res) => {
  try {
    const file = req.url === "/" ? "index.html" : req.url.slice(1);
    if (
      !/^(proof\/)?[\w.-]+\.(png|html|js|css|mp4|webm|vtt|svg|json|zip)$/.test(
        file,
      )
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
      zip: "application/zip",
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
const browser = await launchBrowser();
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
  const auditFailures = [];
  await page.evaluate(axe.source);
  const audit = async (label) => {
    const checks = await page.evaluate(async () =>
      (
        await window.axe.run(document, {
          runOnly: {
            type: "tag",
            values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"],
          },
        })
      ).violations.map((v) => ({
        id: v.id,
        targets: v.nodes.map((n) => n.target),
        why: v.nodes[0]?.failureSummary,
      })),
    );
    if (checks.length) auditFailures.push({ label, checks });
  };
  const snap = async (name) => {
    await page.waitForTimeout(250);
    await page.screenshot({ path: ".local/" + name + ".png" });
  };
  await audit("Home");
  await snap("home");
  const limits = page.getByRole("region", { name: "Seat comparison" });
  for (const seats of [3, 5, 2, 4]) {
    await limits.getByRole("button", { name: seats + " seats" }).click();
    assert.match(
      await limits.innerText(),
      seats > 3 ? /Only 3 seats left · 0 active/ : /Both versions accept/,
    );
  }
  await limits.locator("summary").click();
  const url = new URL(
    await limits
      .getByRole("link", { name: /Draft a GitHub/ })
      .getAttribute("href"),
  );
  assert.equal(
    url.origin + url.pathname,
    "https://github.com/saifmodan2006/proofship-demo/issues/new",
  );
  assert.match(url.searchParams.get("body"), /public/);
  await audit("Review invitation");
  await snap("review");
  await limits.locator("summary").click();
  await page.reload();
  await page.getByRole("region", { name: "Seat comparison" }).waitFor();
  await page.evaluate(axe.source);
  await page.keyboard.press("Tab");
  assert.equal(
    await page.evaluate(() => document.activeElement.textContent),
    "Skip to evidence",
  );
  await page.keyboard.press("Enter");
  assert.equal(await page.evaluate(() => document.activeElement.id), "desk");
  await page.evaluate(() => scrollTo(0, 0));
  await verifyTime(0.25);
  await page.getByRole("button", { name: "See the booking fix →" }).click();
  await snap("studio");
  await audit("Booking");
  await page.getByRole("button", { name: "Zoom original screenshot" }).click();
  assert.equal(await page.locator(".zoom").count(), 1);
  await page.locator(".zoom").click();
  await page.locator("video").evaluate(async (v) => {
    v.muted = true;
    await v.play();
  });
  await page.waitForTimeout(450);
  assert.ok(
    await page.locator("video").evaluate((v) => {
      v.pause();
      return v.currentTime > 0.5 && v.textTracks.length === 1;
    }),
  );
  await page.getByRole("button", { name: "Fieldwork checkout" }).click();
  await verifyTime(7.25);
  await page.locator("video").evaluate(async (v) => {
    v.muted = true;
    await v.play();
  });
  await page.waitForTimeout(500);
  assert.ok(
    await page.locator("video").evaluate((v) => {
      v.pause();
      return v.currentTime > 7.5;
    }),
  );
  await page.locator(".row").nth(1).click();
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
  await click("ProofShip AI home");
  await click("Try checkout");
  await click("Report");
  await page.locator("button.report").first().click();
  await verifyTime(0.25);
  await click("Kiln Studio");
  for (const width of [320, 375, 768, 1280]) {
    await page.setViewportSize({ width, height: 850 });
    await click("ProofShip AI home");
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      "Home " + width,
    );
    if (width === 375) await snap("mobile");
    for (const tab of [
      "Report",
      "AI analysis",
      "Agent tools",
      "Projects",
      "↑ Import JSON",
      "Timeline",
    ]) {
      await click(tab);
      if (width === 375 || width === 1280) await audit(tab + " " + width);
      if (width === 1280) {
        if (tab === "Report") {
          await snap("report");
          const [report] = await Promise.all([
            page.waitForEvent("download"),
            click("Export report"),
          ]);
          assert.equal(
            JSON.parse(await readFile(await report.path(), "utf8")).log.results
              .length,
            6,
          );
          const pdf = await page.pdf({
            format: "A4",
            path: ".local/client.pdf",
            printBackground: true,
          });
          assert.equal(pdf.subarray(0, 4).toString(), "%PDF");
          const [manifest] = await Promise.all([
            page.waitForEvent("download"),
            page.getByRole("link", { name: "Download run manifest" }).click(),
          ]);
          assert.equal(
            JSON.parse(await readFile(await manifest.path(), "utf8")).target,
            "studio",
          );
        }
        if (tab === "AI analysis") {
          await click("Studio transcript");
          await click("Checkout media");
          await click("Studio media");
          const [record] = await Promise.all([
            page.waitForEvent("download"),
            page
              .getByRole("link", { name: "Download analysis record" })
              .click(),
          ]);
          assert.equal(
            JSON.parse(await readFile(await record.path(), "utf8")).mode,
            "media",
          );
          await snap("lab");
        }
      }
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
  await page.evaluate(axe.source);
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
  await audit("Local report");
  await click("Timeline");
  const [brief] = await Promise.all([
    page.waitForEvent("download"),
    click("Export JSON"),
  ]);
  assert.equal(
    JSON.parse(await readFile(await brief.path(), "utf8")).project,
    "Kiln Studio",
  );
  // Verify an independent custom plan instead of reusing public demo observations.
  const custom = await runProject({
    folder: "examples/offline-project",
    outputRoot: ".local/project-runs",
  });
  await click("Projects");
  await click("New project");
  await page
    .getByLabel("Project name", { exact: true })
    .fill("Visual builder verification");
  await click("Add test case");
  await page.getByLabel("Case 2 title").fill("Added acceptance test");
  await click("Apply visual changes");
  await page.getByText("2 valid test case(s)", { exact: false }).waitFor();
  await page.setViewportSize({ width: 375, height: 900 });
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
    "Visual editor mobile",
  );
  await audit("Visual editor mobile");
  await page.setViewportSize({ width: 1280, height: 900 });
  const [recorderZip] = await Promise.all([
    page.waitForEvent("download"),
    page
      .getByRole("link", {
        name: "Download Chrome recorder (unpacked extension)",
      })
      .click(),
  ]);
  assert.equal(
    (await readFile(await recorderZip.path())).subarray(0, 4).toString("hex"),
    "504b0304",
  );
  await page.getByLabel("Import recorded journey").setInputFiles({
    name: "recording.json",
    mimeType: "application/json",
    buffer: Buffer.from(
      JSON.stringify({
        version: 1,
        source: "proofship-recorder",
        truncated: false,
        events: [
          { action: "input", target: "name" },
          { action: "click", target: "save" },
        ],
      }),
    ),
  });
  await page
    .getByText("Journey imported as a draft", { exact: false })
    .waitFor();
  await click("Apply visual changes");
  await page
    .getByText("Replace every recording outcome placeholder", { exact: false })
    .waitFor();
  await page
    .getByLabel("Import plan")
    .setInputFiles("examples/offline-project/plan.json");
  await page.getByText("2 valid test case(s)", { exact: false }).waitFor();
  await page
    .getByLabel("Import report.json")
    .setInputFiles(join(custom.output, "report.json"));
  await page.getByText("Plan digest matched", { exact: false }).waitFor();
  await page
    .getByLabel("Choose all report screenshots")
    .setInputFiles(
      custom.report.results.map((r) => join(custom.output, r.screenshot.file)),
    );
  await click("Verify screenshot hashes");
  await page
    .getByText("Screenshot integrity verified", { exact: false })
    .waitFor();
  assert.equal(await page.locator(".projectProofs img").count(), 4);
  const reviewedCommit = "a".repeat(40);
  const combined = {
    version: 1,
    source: "proofship-shipwitness-combined",
    createdAt: new Date().toISOString(),
    review: { candidateCommit: reviewedCommit, requiredChecks: ["api"] },
    proofship: {
      candidateCommit: null,
      planSHA256: custom.report.planSHA256,
      reportSHA256: createHash("sha256")
        .update(await readFile(join(custom.output, "report.json")))
        .digest("hex"),
      comparisons: custom.report.comparisons.map(({ id, status }) => ({
        id,
        status,
      })),
      passed: true,
      verifiedScreenshots: 4,
    },
    shipwitness: {
      runSHA256: "b".repeat(64),
      verifiedScreenshots: 0,
      summary: {
        id: randomUUID(),
        schema: 2,
        version: "0.2.0",
        commit: reviewedCommit,
        configHash: "c".repeat(64),
        planHash: "d".repeat(64),
        policy: { passed: true, unmet: [] },
        results: [{ id: "api", status: "passed", durationMs: 10 }],
      },
    },
  };
  await page
    .getByLabel("Import combined release report")
    .setInputFiles({
      name: "combined.json",
      mimeType: "application/json",
      buffer: Buffer.from(
        JSON.stringify({ ...combined, decision: reviewDecision(combined) }),
      ),
    });
  await page
    .getByText("Candidate revision mismatch or missing", { exact: true })
    .waitFor();
  await audit("Combined report");
  await audit("Custom project report");
  await snap("projects");
  await page.reload();
  await click("Projects");
  await page
    .getByRole("button", { name: "Profile settings", exact: true })
    .waitFor();
  // Tamper with a response only inside a disposable test page.
  const blocked = await browser.newPage();
  await blocked.route("**/studio-evidence.json", async (route) => {
    const response = await route.fetch();
    const json = await response.json();
    json.results[0].file = "proof/wrong.png";
    await route.fulfill({ response, json });
  });
  await blocked.goto(page.url());
  await blocked.getByRole("alert").waitFor({ timeout: 10000 });
  assert.equal(await blocked.locator(".pass").count(), 0);
  await blocked.close();
  assert.deepEqual(errors, []);
  console.log(JSON.stringify(auditFailures));
  assert.equal(auditFailures.length, 0);
  console.log(
    "Playback interface, provenance, viewports, rejection, IndexedDB approval, reload and removal passed",
  );
} finally {
  await browser.close();
  server.close();
}
