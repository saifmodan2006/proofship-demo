import { chromium } from "playwright";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import { brief, plan } from "../src/contract.ts";
import { compile, packet } from "../src/approval.ts";
const local = process.argv.includes("--local");
if (local && process.env.CI) throw Error("Local plan forbidden in CI");
const root = local ? ".local/run" : "dist";
const hash = (data) => createHash("sha256").update(data).digest("hex");
const read = async (path) => JSON.parse(await readFile(path, "utf8"));
const targets = local ? ["local"] : ["brief", "studio"];
const browser = await chromium.launch(
  process.platform === "win32" || process.env.PROOFSHIP_CHROME === "1"
    ? { channel: "chrome" }
    : {},
);
try {
  for (const target of targets) {
    const prefix = target === "studio" ? "studio-" : "";
    const selection = local
      ? packet.parse(
          await read(
            process.argv.includes("--smoke")
              ? ".local/smoke-plan.json"
              : ".local/approved.json",
          ),
        )
      : null;
    const demo =
      selection?.doc ?? brief.parse(await read("public/" + target + ".json"));
    const digest = hash(JSON.stringify(demo));
    let operations;
    if (selection) operations = compile(selection);
    else {
      const policy = (await read("tools/review.json"))[target];
      assert.equal(
        digest,
        policy.digest,
        "Fixture changed. Review each assertion again.",
      );
      operations = demo.requirements
        .filter((r) => policy.ids.includes(r.id))
        .map(plan);
    }
    assert.ok(operations.length, "No executable, approved operation");
    const results = [];
    const boundary = [];
    await mkdir(root + "/proof", { recursive: true });
    for (const build of ["original", "patched"]) {
      for (const { operation: k, id, target: app } of operations) {
        assert.notEqual(k, "manual");
        const html = await readFile(
          app === "Kiln Studio" ? "tools/studio.html" : "tools/checkout.html",
          "utf8",
        );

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
        await page.setContent(
          html.replace("FIXED", String(build === "patched")),
        );
        let passed, actual, shot;
        if (k === "capacity" || k === "requiredEmail" || k === "cancellation") {
          if (k === "capacity") await page.fill("#seats", "5");
          if (k === "requiredEmail") await page.fill("#email", "");
          await page.click("#reserve");
          if (k === "cancellation") {
            assert.equal(await page.innerText("#total"), "Active bookings: 1");
            await page.click("#cancel");
          }
          const message = await page.innerText("#statusText");
          const count = await page.innerText("#total");
          actual = message + " · " + count;
          passed =
            count === "Active bookings: 0" &&
            message ===
              {
                capacity: "Only 3 seats left",
                requiredEmail: "Email required",
                cancellation: "Booking cancelled",
              }[k];
        } else if (k === "mobile") {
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
          assert.ok(["confirmation", "duplicate"].includes(k));
          await page.click("#order");
          if (k === "duplicate") await page.click("#order");
          actual = await page.innerText("#receipt");
          passed = actual === "Order confirmed · Orders: 1";
        }
        assert.deepEqual(errors, []);
        shot ??= await page.screenshot();
        const file = "proof/" + prefix + id + "-" + build + ".png";
        await writeFile(root + "/" + file, shot);
        results.push({
          id,
          operation: k,
          app,
          fixtureSHA256: hash(html),
          build,
          passed,
          actual,
          file,
          ms: Math.round(performance.now() - start),
          sha256: createHash("sha256").update(shot).digest("hex"),
        });
        if (!local && k === "capacity") {
          for (const seats of [2, 3, 4, 5]) {
            const probe = await ctx.newPage();
            probe.setDefaultTimeout(4000);
            await probe.setContent(
              html.replace("FIXED", String(build === "patched")),
            );
            await probe.fill("#seats", String(seats));
            await probe.click("#reserve");
            const message = await probe.innerText("#statusText");
            const active = Number(
              (await probe.innerText("#total")).split(": ")[1],
            );
            const accepted = build === "original" || seats <= 3;
            assert.equal(
              message,
              accepted ? "Reservation confirmed" : "Only 3 seats left",
            );
            assert.equal(active, accepted ? 1 : 0);
            boundary.push({ build, seats, message, active });
            await probe.close();
          }
          for (const seats of ["0", "-1", "", "1.5"]) {
            const probe = await ctx.newPage();
            probe.setDefaultTimeout(4000);
            await probe.setContent(
              html.replace("FIXED", String(build === "patched")),
            );
            await probe.fill("#seats", seats);
            await probe.click("#reserve");

            const patched = build === "patched";
            const description = `${build} with seats ${JSON.stringify(seats)}`;
            assert.equal(
              await probe.innerText("#statusText"),
              patched
                ? "Enter a whole number of seats, at least 1"
                : "Reservation confirmed",
              description,
            );
            assert.equal(
              await probe.innerText("#total"),
              patched ? "Active bookings: 0" : "Active bookings: 1",
              description,
            );
            assert.equal(
              await probe.locator("#cancel").isDisabled(),
              patched,
              description,
            );
            await probe.close();
          }
        }
        await ctx.close();
      }
    }
    assert.equal(results.length, operations.length * 2);
    if (!local) {
      assert.equal(results.length, target === "studio" ? 6 : 8);
      assert.deepEqual(
        results.filter((r) => !r.passed).map((r) => [r.id, r.build]),
        [
          [target === "studio" ? "REQ-01" : "REQ-02", "original"],
          ["REQ-03", "original"],
        ],
      );
    }
    await writeFile(
      root + "/" + prefix + "evidence.json",
      JSON.stringify(
        {
          digest,
          target,
          commit: process.env.GITHUB_SHA || "local",
          run: process.env.GITHUB_RUN_ID || "",
          at: new Date().toISOString(),
          browser: browser.version(),
          ...(target === "studio" ? { boundary } : {}),
          results,
        },
        null,
        2,
      ),
    );
    console.log(target, results.length, "fresh browser observations");
  }
} finally {
  await browser.close();
}
