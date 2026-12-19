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

## Platform edition: local-first project workspace

**Projects** in the hosted demo provides multi-project drafts, validation, exports and report inspection. Use only public/synthetic data on GitHub Pages. The workspace checks that your imported report matches the exact plan bytes, checks each assertion against the plan, and verifies locally selected PNG digests. An imported report remains an editable record, not a signed certification. Projects persist in browser storage; screenshot previews are session-only.

### Authorized staging-site comparison

For real prototype or staging URLs you control, prepare `.local/live-project/plan.json` and `.local/live-project/targets.json`:

```json
{"original":"http://127.0.0.1:3000/old","patched":"http://127.0.0.1:3000/new"}
```

Use two distinct HTTPS URLs or literal loopback HTTP URLs. Explicitly review the plan operations and both URLs; do not test third-party systems without authorization. Use non-production test accounts/data. The runner has fresh browser contexts, allows only same-origin GET/HEAD, rejects redirects, blocks service workers and WebSockets, and never accepts credentials or arbitrary code. This does not support sign-in flows, cross-origin assets, actual POST submissions or general security testing. GET requests can still have effects on improperly designed servers, so use controlled staging environments only.

```sh
npm run verify:live -- --confirm-owned-staging
```

The local comparison output includes hashes, recorded observations and screenshot evidence. A missing target, browser error or failed evidence capture is inconclusive, not a pass. The CLI is never remotely exposed and refuses local live execution in CI.

### Recording intake, AI assistance and developer tools

Place a short trusted redacted recording at `.local/custom.mp4`, then with FFmpeg and FFprobe installed:

```sh
npm run prepare:video -- --confirm-redacted
```

The local utility proposes sample boundaries using audio silence detection, falling back to a regular interval if there are none. **These are not automatically recognized utterances.** Review and correct the proposed timestamps, then save as `.local/cues.json`. Use the existing signed-in Codex media analyzer with `PROOFSHIP_REDACTED=yes` and `npm run analyze -- custom media`. The model step is optional; it uses your included usage, which may have limits. No key, paid API or model call is required to run the tests.

Connect compatible agent clients with `npm run connect`. The two generic plan tools `get_project_plan_schema` and `validate_project_plan` return a schema and validate agent proposals without approving or executing them. Review the resulting JSON before running. Both original agent tools and recorded Astra benchmark remain available.

### GitHub evidence summaries

```sh
npm run report:pr -- run-AbCd12
```

Replace the example run ID with your local run folder name. The command validates the report, checks available screenshot hashes and prints a Markdown comparison summary suitable for manual review before posting on a pull request. It omits URLs, raw observations and project names. The GitHub Actions workflow runs only committed synthetic evidence and writes a verification summary; it does not execute arbitrary fork-supplied URLs or upload local reports.

### Team workspace (local self-hosted)

```sh
npm run team
```

Open http://127.0.0.1:8745 on the same machine. On the first start the terminal prints a one-time administrator setup token. Use a unique password at least 12 characters long. The administrator can create short-lived single-use username-bound invites. Project owners can grant/revoke editor or viewer access; editors modify the plan, viewers read it. Revision checks reject stale writes instead of silently overwriting a teammate's update. Project execution is intentionally outside this server. Sign out at the end of a session.

The SQLite database is private to the local operating-system account, at `.local/team/team.sqlite`. Keep this directory and backups private. The service uses hashed passwords, expiring cookie sessions, request-origin and host checks, bounded JSON input, and membership checks. This local service is not Internet-facing, not encrypted at rest and not a production multi-tenant SaaS. It has no password-recovery, MFA, hosted email, payment processing, or remote TLS configuration. Do not proxy it to the Internet. The public site cannot reach it.

### Deployment and monetization boundaries

GitHub Pages hosts the public synthetic demo and local project designer. No backend, paid inference endpoint, billing processor, recurring plan or new infrastructure is enabled. The local team service and browser runner are free to run on the operator's machine. A commercial hosted edition requires verified infrastructure terms, secure tenant isolation, TLS, encrypted backups with recovery tests, operational monitoring, account recovery, abuse controls and a separately authorized payment integration. See [release boundaries](PLATFORM-RELEASE.md).

## Combine ShipWitness and ProofShip evidence

The v2.1 beta integrates the independently maintained [ShipWitness CLI](https://github.com/saifmodan2006/ShipWitness) v0.2.0 (MIT) with ProofShip browser acceptance comparisons. No paid API or hosted service is required.

1. In **Projects**, create or edit a plan with the visual test builder. Enter the full 40-character candidate Git commit you have independently reviewed. Apply changes and export the exact plan bytes; use synthetic test values. Review and execute the acceptance plan against the original and candidate fixtures using the existing runner.
2. In the trusted candidate repository, install or invoke the pinned v0.2.0 ShipWitness package. Preview its plan. For a repository with reviewed build and test scripts and a configured authorized read-only API check, run:

   ```sh
   npx --yes shipwitness@0.2.0 verify --plan --only build,test,api --allow-network
   npx --yes shipwitness@0.2.0 verify --approve --only build,test,api --allow-network
   ```

   Only approve known scripts in a dedicated test environment; omit the network flag when no network checks are needed. Configure the API check using ShipWitness's own documented API schema, and choose check IDs that match your release requirements. A stale, skipped or failed mandatory result must not be treated as a pass.
3. In the ProofShip repository, create the following local input directory (copy only reviewed runs):

   ```text
   .local/combined/
     plan.json                 # exact exported acceptance plan
     review.json               # reviewed candidate and mandatory engineering check IDs
     proofship/
       report.json
       screenshots/            # all original and candidate PNGs
     shipwitness/
       run.json
       run.sha256
       [any evidence PNGs]      # from .shipwitness/<run ID>/
   ```

   Example review.json (replace the example revision with the actual reviewed SHA):

   ```json
   {"candidateCommit":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","requiredChecks":["build","test","api"]}
   ```

4. Run `npm run combine:evidence -- --confirm-reviewed-evidence`. The bridge validates the exact plan digest, report assertions and both source run manifests; rehashes screenshots; and excludes raw logs, URLs, commands, project names and observations. Any failed acceptance comparison, failed engineering policy, missing required check or commit mismatch blocks review. A malformed or tampered input is rejected.
5. In Projects, import the resulting `combined-*.json` under **ShipWitness + ProofShip**. The UI checks it against the exact project plan and recomputes the decision. The two additional read-only MCP tools `get_combined_review_schema` and `review_combined_report` support agent review without running any commands.

**Review-ready is not release approval.** The operator-declared candidate SHA in ProofShip is not cryptographic proof that a fixture or deployed site came from that commit. Digests establish consistency, not authenticity or an independent signature. Review the actual checkout, candidate build, staging target, source runs and required policy before shipping. The combined JSON remains editable; the browser and MCP validate metadata, not the original screenshot bytes.

### Record a browser journey

Download the recorder ZIP from the visual builder, extract it, and open Chrome's Extensions page (`chrome://extensions`). Enable Developer mode and Load unpacked using the extracted folder containing manifest.json. It is not a Chrome Web Store installation. Open an authorized synthetic/staging HTTP(S) page and explicitly confirm recording in the extension popup. Start, perform interactions, reopen the popup, stop and export the JSON. Import it into the visual builder; input values are blank drafts and the outcome placeholder must be replaced with a real assertion before applying. Review all actions and expected outcomes.

The recorder is single-document, limited to 11 supported actions with unique simple element IDs. Navigation discards the in-memory recording. It does not capture input values, passwords, page text, screenshots, URLs, or background browsing; there is no network, persistent storage, broad host permission, or automatic execution. Unsupported controls and truncated journeys need operator revision. Keep all recordings synthetic and review element IDs before sharing.

### Reproduce the native integration test

The ordinary test suite covers synthetic malformed, tampered, missing and mismatched evidence plus trusted recorder content-script events. To additionally run the actual pinned ShipWitness package against a disposable Git repository and loopback API (healthy and failing responses), install `shipwitness@0.2.0` in a separate directory, set `PROOFSHIP_SHIPWITNESS_CLI` to its absolute `dist/cli.js` path and run `npm test`. This test does not contact customer systems.

## Hosted team pilot package (v2.2 preview)

A separate, credential-free deployment candidate is under [cloud/](cloud/DEPLOYMENT.md). The invite-only Worker/D1 implementation provides GitHub login, multi-tenant workspace roles, encrypted plans and combined release metadata, project revisions, owner plan backup/restore, rate bounds, event retention and a consent-based feedback form. It never runs tests or stores raw screenshot evidence in the cloud. Use `npm run cloud:build` and `npm run cloud:test` for the local runtime and browser verification. The cloud app is **not deployed**, and GitHub Pages remains a synthetic static showcase. Billing is explicitly disabled. See the release gates and zero-cost deployment instructions before any real provisioning.
