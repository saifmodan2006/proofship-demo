import { hasRecordingPlaceholder } from "../src/recorder.ts";
import { projectPlan, compareCases } from "../src/project.ts";
export { projectPlan };
import { createHash } from "node:crypto";
import {
  lstat,
  readFile,
  mkdir,
  mkdtemp,
  writeFile,
  appendFile,
} from "node:fs/promises";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { launchBrowser } from "./browser.mjs";

const hash = (data) => createHash("sha256").update(data).digest("hex");
export async function regularFile(path, limit) {
  const info = await lstat(path);
  if (!info.isFile() || info.size > limit)
    throw Error("Expected a small regular file: " + path);
  const data = await readFile(path);
  if (data.length > limit) throw Error("File exceeds size limit: " + path);
  return data;
}

export async function directory(path, create = false) {
  if (create) await mkdir(path, { recursive: true });
  if (!(await lstat(path)).isDirectory())
    throw Error("Expected a real directory: " + path);
}

export async function loadProject(folder) {
  await directory(folder);
  const [planBytes, original, patched] = await Promise.all([
    regularFile(join(folder, "plan.json"), 100_000),
    regularFile(join(folder, "original.html"), 1_000_000),
    regularFile(join(folder, "patched.html"), 1_000_000),
  ]);
  const plan = projectPlan.parse(JSON.parse(planBytes.toString("utf8")));
  return { plan, planSHA256: hash(planBytes), fixtures: { original, patched } };
}

async function observe(page, s) {
  if (s.action === "assertNoOverflow") {
    return page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    );
  }
  const locator = page.locator("#" + s.target);
  if (s.action === "assertVisible") return locator.isVisible();
  if (s.action === "assertEnabled") return locator.isEnabled();
  if (s.action === "assertValue") return locator.inputValue();
  return (await locator.isVisible()) ? locator.innerText() : null;
}

async function verifyCase(
  browser,
  input,
  viewport,
  c,
  build,
  output,
  live = false,
) {
  const ctx = await browser.newContext({
    viewport,
    offline: !live,
    serviceWorkers: "block",
    acceptDownloads: false,
  });
  try {
    await ctx.route("**/*", async (route) => {
      if (!live) return route.abort();
      const req = route.request();
      try {
        if (
          new URL(req.url()).origin === new URL(input).origin &&
          ["GET", "HEAD"].includes(req.method())
        ) {
          const response = await route.fetch({
            maxRedirects: 0,
            timeout: 5000,
          });
          if (response.status() >= 300 && response.status() < 400)
            return route.abort();
          return route.fulfill({ response });
        }
      } catch {}
      return route.abort();
    });
    await ctx.routeWebSocket("**/*", (ws) => ws.close());
    const page = await ctx.newPage();
    page.setDefaultTimeout(2000);
    page.setDefaultNavigationTimeout(2000);
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message.slice(0, 500)));
    page.on("dialog", (dialog) => dialog.dismiss().catch(() => {}));
    const observations = [];
    let status = "pass",
      error = null,
      screenshot = null;
    const start = performance.now();
    try {
      if (live) {
        const response = await page.goto(input, {
          waitUntil: "domcontentloaded",
        });
        if (
          !response?.ok() ||
          new URL(page.url()).origin !== new URL(input).origin
        )
          throw Error("Target returned an error or left its reviewed origin");
      } else {
        await page.setContent(input.toString("utf8"), {
          waitUntil: "domcontentloaded",
        });
      }
      for (const [index, s] of c.steps.entries()) {
        if (s.action === "click") await page.locator("#" + s.target).click();
        else if (s.action === "fill")
          await page.locator("#" + s.target).fill(s.value);
        else {
          const expected = s.action === "assertNoOverflow" ? true : s.expected;
          let actual;
          // Wait briefly for an asynchronous UI update without accepting a missing assertion.
          const deadline = performance.now() + 1500;
          do {
            actual = await observe(page, s);
            if (actual === expected || performance.now() >= deadline) break;
            await new Promise((r) => setTimeout(r, 50));
          } while (true);
          const passed = actual === expected;
          observations.push({
            step: index + 1,
            action: s.action,
            ...(s.target ? { target: s.target } : {}),
            expected,
            actual: typeof actual === "string" ? actual.slice(0, 2000) : actual,
            passed,
          });
          if (live && new URL(page.url()).origin !== new URL(input).origin)
            throw Error("Navigation left reviewed origin");
          if (!passed) {
            status = "fail";
            break;
          }
        }
      }
    } catch (e) {
      status = "error";
      error = String(e).slice(0, 1000);
    }
    try {
      const png = await page.screenshot({
        timeout: 3000,
        animations: "disabled",
      });
      const file = join("screenshots", c.id + "-" + build + ".png");
      await writeFile(join(output, file), png, { flag: "wx" });
      screenshot = { file: file.replaceAll("\\", "/"), sha256: hash(png) };
    } catch (e) {
      status = "error";
      error = "Screenshot unavailable: " + String(e).slice(0, 900);
    }
    if (errors.length) {
      status = "error";
      error = "Uncaught page errors: " + errors.join("; ").slice(0, 900);
    }
    return {
      id: c.id,
      title: c.title,
      build,
      status,
      observations,
      error,
      screenshot,
      elapsedMs: Math.round(performance.now() - start),
    };
  } finally {
    await ctx.close();
  }
}

export async function runComparison({
  plan,
  planSHA256,
  inputs,
  outputRoot,
  live = false,
}) {
  plan = projectPlan.parse(plan);
  if (hasRecordingPlaceholder(plan))
    throw Error(
      "Replace the recording outcome placeholder and review the plan before executing.",
    );
  await directory(outputRoot, true);
  const output = await mkdtemp(join(resolve(outputRoot), "run-"));
  await mkdir(join(output, "screenshots"));
  const browser = await launchBrowser();
  try {
    const results = [];
    for (const build of ["original", "patched"])
      for (const c of plan.cases)
        results.push(
          await verifyCase(
            browser,
            inputs[build],
            plan.viewport,
            c,
            build,
            output,
            live,
          ),
        );
    const comparisons = compareCases(
      results,
      plan.cases.map((c) => c.id),
    );
    const passed = comparisons.every((c) =>
      ["fixed", "preserved"].includes(c.status),
    );
    const report = {
      version: 1,
      source: live ? "local-live-project" : "local-custom-project",
      project: plan.project,
      ...(plan.candidateCommit
        ? { candidateCommit: plan.candidateCommit }
        : {}),
      at: new Date().toISOString(),
      browser: browser.version(),
      viewport: plan.viewport,
      planSHA256,
      ...(live
        ? { targets: inputs }
        : {
            fixtureSHA256: {
              original: hash(inputs.original),
              patched: hash(inputs.patched),
            },
          }),
      passed,
      comparisons,
      results,
    };
    await writeFile(
      join(output, "report.json"),
      JSON.stringify(report, null, 2),
      { flag: "wx" },
    );
    return { output, report };
  } finally {
    await browser.close();
  }
}

export async function runProject({ folder, outputRoot }) {
  const { plan, planSHA256, fixtures } = await loadProject(folder);
  return runComparison({ plan, planSHA256, inputs: fixtures, outputRoot });
}

async function main() {
  const args = process.argv.slice(2).join(" ");
  const example = args === "--example";
  if (!example && args !== "--local --confirm-reviewed") {
    throw Error(
      "Use --example or --local --confirm-reviewed after reviewing the trusted local HTML and plan.",
    );
  }
  if (!example && process.env.CI)
    throw Error("Custom project execution is not permitted in CI");
  await directory(".local", true);
  const { output, report } = await runProject({
    folder: example ? "examples/offline-project" : ".local/project",
    outputRoot: ".local/project-runs",
  });
  for (const c of report.comparisons)
    console.log(c.id, c.original, "->", c.patched, c.status);
  console.log("Local report:", join(output, "report.json"));
  if (example && process.env.CI && process.env.GITHUB_STEP_SUMMARY) {
    const { readVerifiedSummary } = await import("./report-pr.mjs");
    await appendFile(
      process.env.GITHUB_STEP_SUMMARY,
      await readVerifiedSummary(output),
    );
  }
  if (!report.passed) process.exitCode = 1;
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
