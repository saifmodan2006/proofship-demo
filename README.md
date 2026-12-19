# ProofShip AI

[Open the evidence lab](https://saifmodan2006.github.io/proofship-demo/) · [Latest verification](https://github.com/saifmodan2006/proofship-demo/actions) · [Measured comparison](BENCHMARK.md)

Select Kiln Studio and play the first request. The speaker says “block this” while reserving five of three remaining seats. Inspect the proposal under AI analysis and compare both browser runs. The checkout demo and its original reviewed assertion set are still available.

## Try a one-minute review

On the homepage, choose **3 seats** and then **4 seats**. Does the patch still let someone book the last seat? The comparison replays eight additional offline Playwright observations in the [booking manifest](https://saifmodan2006.github.io/proofship-demo/studio-evidence.json). They are exploratory tests, separate from the approved five-seat requirement. Choose **Give feedback** or [open an issue](https://github.com/saifmodan2006/proofship-demo/issues/new) with one thing you would still need before signing off. GitHub issues are public. Use synthetic examples and leave out client data.

## How it works

1. GPT-6.3 Astra in an authorized Codex session receives a supplied transcript or extracted audio and timed JPEG frames. The CLI does not upload a native video. The Pages app replays published records without contacting a model.
2. The agent calls ProofShip MCP to inspect the contract and compile proposals. Only catalog assertions with matching criteria and supported scope can execute. Inferred, ambiguous and out-of-scope requests require manual review.
3. The [review file](tools/review.json) pins the exact synthetic documents and selected IDs. CI runs both variants with offline browser contexts. The initial checkout uses its original fixture. Studio uses the validated model document. No client acceptance is implied.
4. Report → Print / PDF provides a human-readable handoff. The JSON report contains observations and image digests. Imported records cannot inherit the demo results.

## Reproduce with Codex

Node 24, an authenticated Codex client with access to GPT-6.3 Astra, and FFmpeg on PATH are needed only for a new analysis. Use an existing ChatGPT login with included capacity. This uses plan allowances. No API keys or model downloads. On Windows use the desktop codex.exe if an older npm shim reports model_not_found. Verify the local catalog with codex debug models.

```sh
git clone https://github.com/saifmodan2006/proofship-demo.git
cd proofship-demo
npm ci --omit=dev --ignore-scripts --no-audit --no-fund
npm run connect
npm run analyze -- studio transcript
npm run analyze -- studio media
npm run analyze -- brief media
```

Connect registers the local stdio server once. Restart an existing Codex client after setup. For other compatible hosts use node with the absolute tools/mcp.mjs path. The MCP server doesn't call a model itself. In this project use $proofship-intake and $proofship-review. Ask the latter to inspect project studio and REQ-01. For other clients, see [the server](tools/mcp.mjs).

The analyzer uses the [Codex app server](https://developers.openai.com/codex/app-server) through stdio. It checks the signed-in account and selected model, requires both MCP calls and checks that the final output matches the compiled document. Import .local/studio-media-import.json in the browser. A receipt is stored beside it. This requires the model to support local audio and image inputs. Do not enable usage-based overages.

### Redacted synthetic input

Use trusted synthetic MP4 only, under two minutes. In .local create custom.mp4 and cues.json containing 1–12 ascending segment boundaries with lines, for example `[[0,"Reject empty email"],[7,"Show a confirmation"]]`. Media mode samples one second after each boundary and uses the audio. Transcript mode reads supplied text. Set PROOFSHIP_REDACTED=yes in your process after reviewing the material, then run npm run analyze -- custom media. This sends media to your signed-in agent. Check the output against the source. Never pass confidential data to the agent or public project. Cue times are supplied, not independently discovered.

### New plans

Import a validated document and review its requests. Reopen a decision if necessary. Under Report choose Export plan. A plan is a local instruction file and not a signed identity record. Recheck its contents. With development dependencies installed, save it as .local/approved.json and run npm run verify:local. Fresh screenshots and evidence.json appear in .local/run. This only exercises the two built-in apps. It cannot execute URLs, generated commands or arbitrary browser steps. No local data is sent to CI. Only maintainers adding reviewed synthetic fixtures to source trigger new cloud runs.

## Development

Use npm ci, then npm run build, npm run verify, npm test and npm run smoke. Use installed Chrome on Windows or set PROOFSHIP_CHROME=1 elsewhere. Otherwise install the matching Playwright Chromium. The free GitHub Actions Linux runner uses installed Chrome. The workflow builds, tests and publishes dist only, without pull-request deployment. Keep secrets, private files and agent logs out of version control. .local is ignored.

## Trust boundaries

Only synthetic and redacted data is suitable. IndexedDB is unencrypted and shared with other projects on this Pages origin. One brief and its local review history persist until replaced or deleted. Local media uses session object URLs. Browser exports are editable. Check the run ID, source commit and screenshot hashes for official evidence. Identical screenshots can have identical hashes across fresh runs. Encryption, user authentication, hosted execution and arbitrary site verification are outside this demo.

## Verify a different prototype locally

The custom-project runner is separate from the AI-generated demo checks. It compares **two trusted self-contained HTML fixtures** against a human-authored acceptance plan. It supports clicks, text entry, exact visible text and input values, visibility, enabled state, and viewport overflow assertions. It reports fixed, preserved, regressed, still-failing and inconclusive cases. New projects cannot inherit the published demo's results.

Install the development dependencies and a Playwright-compatible Chromium browser. Run the included profile settings example:

```sh
npm run verify:project -- --example
```

It detects a missing display-name validation before the fix and preserves valid saves in both versions. To test your own trusted prototype, create `.local/project/` with exactly these input files:

- `original.html`: the baseline, with styles and scripts embedded.
- `patched.html`: the proposed fix, with styles and scripts embedded.
- `plan.json`: a manually reviewed plan based on [the example](examples/offline-project/plan.json).

Targets are plain HTML element IDs, without the `#` prefix. Every case must end in an assertion. Text and value comparisons are exact; visibility means visible according to Playwright (a missing target is not visible). Use `assertNoOverflow` without a target to compare the document width to the chosen viewport. Use meaningful assertions that verify the expected behavior, not just the presence of a button.

Review the three files yourself before running:

```sh
npm run verify:project -- --local --confirm-reviewed
```

The runner writes a new `.local/project-runs/run-*/report.json` and screenshots with SHA-256 digests. It exits nonzero for regressions, remaining failures or inconclusive checks. Confirming a reviewed plan is an operator instruction, not authentication or a signature.

This is **offline prototype verification**, not arbitrary website testing. No URLs, arbitrary selectors, generated scripts, shell commands, model output, backend calls or external resources are accepted as plan operations. The trusted fixture HTML itself can contain scripts, so do not use untrusted HTML, client data or credentials. Network routes and WebSockets are blocked; this is not an adversarial-code sandbox. Use a dedicated test environment. Runs are local only, not included in GitHub Pages, and do not update the demo's evidence. The custom runner requires no model session or API keys. To use a locally installed compatible browser, set `PROOFSHIP_BROWSER_EXECUTABLE` to its absolute executable path.
