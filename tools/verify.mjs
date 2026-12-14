import { chromium } from "playwright";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import { brief, plan } from "../src/contract.ts";
const demo = brief.parse(
  JSON.parse(await readFile("public/brief.json", "utf8")),
);
const html = await readFile("tools/checkout.html", "utf8");
const results = [];
await mkdir("dist/proof", { recursive: true });
const browser = await chromium.launch(
  process.platform === "win32" || process.env.PROOFSHIP_CHROME === "1" ? { channel: "chrome" } : {},
);
try {
  for (const build of ["original", "patched"]) {
    for (const item of demo.requirements) {
      const { operation: k, id } = plan(item);
      if (k === "manual") continue;
      const start = performance.now();
      const ctx = await browser.newContext({
        viewport: { width: 375, height: 690 },
        offline: true,
        serviceWorkers: "block",
      });
      await ctx.route("**/*", (route) => route.abort());
      const page = await ctx.newPage();
      const errors = [];
      page.on("pageerror", (e) => errors.push(e.message));
      page.on("console", (m) => {
        if (m.type() === "error") errors.push(m.text());
      });
      page.setDefaultTimeout(4000);
      await page.setContent(html.replace("FIXED", String(build === "patched")));
      let passed, actual, shot;
      if (k === "mobile") {
        const w = await page.evaluate(
          () => document.documentElement.scrollWidth,
        );
        const visible = await page.locator("#order").isVisible();
        actual =
          w + " px wide · Order button " + (visible ? "visible" : "hidden");
        passed = w <= 375 && visible;
      } else if (k === "coupon") {
        const states = [];
        for (const code of ["BAD", "SAVE10"]) {
          await page.fill("#code", code);
          await page.click("form button");
          states.push(
            (await page.innerText("#feedback")) +
              " · " +
              (await page.innerText("strong")),
          );
          if (code === "BAD") shot = await page.screenshot();
        }
        passed =
          states[0] === "Invalid code · $48.00" &&
          states[1] === "Discount applied · $43.20";
        actual = states.join(" → ");
      } else {
        await page.click("#order");
        if (k === "duplicate") await page.click("#order");
        actual = await page.innerText("#receipt");
        passed = actual === "Order confirmed · Orders: 1";
      }
      assert.deepEqual(errors, []);
      shot ??= await page.screenshot();
      const file = "proof/" + id + "-" + build + ".png";
      await writeFile("dist/" + file, shot);
      results.push({
        id,
        build,
        passed,
        actual,
        file,
        ms: Math.round(performance.now() - start),
        sha256: createHash("sha256").update(shot).digest("hex"),
      });
      await ctx.close();
    }
  }
  assert.equal(results.length, 8);
  assert.deepEqual(
    results.filter((r) => !r.passed).map((r) => [r.id, r.build]),
    [
      ["REQ-02", "original"],
      ["REQ-03", "original"],
    ],
  );
  await writeFile(
    "dist/evidence.json",
    JSON.stringify(
      {
        commit: process.env.GITHUB_SHA || "local",
        run: process.env.GITHUB_RUN_ID || "",
        at: new Date().toISOString(),
        browser: browser.version(),
        results,
      },
      null,
      2,
    ),
  );
  console.log(
    "Eight browser assertions recorded. Both seeded defects reproduced and both fixes verified.",
  );
} finally {
  await browser.close();
}

