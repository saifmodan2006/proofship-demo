# ProofShip · Evidence lab

[Open the interactive demo](https://saifmodan2006.github.io/proofship-demo/) · [Verification runs](https://github.com/saifmodan2006/proofship-demo/actions) · [Example document](public/brief.json)

Select a request to seek through a synthetic client recording. Compare original and patched checkout observations, zoom into real screenshots and inspect a run in GitHub Actions. The invalid coupon changes the total from $48 to $43.20 on the defective checkout. A duplicate submission creates two orders. The patched variant must pass both assertions. A fifth request stays outside scope.

## No server required for viewing

React and TypeScript run on GitHub Pages. The static site reads precomputed evidence generated in CI. The page does not launch tests, call a model or hold credentials. Import JSON accepts a strict requirements document only. Review proposed checks, save approvals and export a report. Imported records can never inherit the demo's outcomes.

Use only synthetic or redacted text. Browser storage is unencrypted and scoped to the entire site origin, including sibling Pages projects. One saved brief is kept until replaced or deleted. An optional local video is attached via an object URL and discarded on reload. No imported data is sent to the repo or a service. GitHub receives normal site requests. Do not submit private files through issues, pull requests, workflows or agent prompts.

## Connect your own agent

Use Node 24 and a client supporting stdio MCP. Only the agent host performs AI inference. Its subscription limits and data policies apply. No OpenAI key, Python service, model or local browser installation is needed for MCP use. From a trusted checkout of this repository, install production packages only.

```sh
npm ci --omit=dev --ignore-scripts --no-fund --no-audit
codex mcp add proofship -- node "/absolute/path/to/proofship-demo/tools/mcp.mjs"
codex mcp list
```

Replace the example with the real absolute path. Restart your client and open this project so it can discover the two skills in .agents/skills. Other stdio clients can launch node with that same absolute file as their only argument. Use a client that supports stdio. Pages cannot host a persistent remote MCP process.

- Ask **$proofship-intake** to analyze synthetic lines such as `7|An invalid coupon must leave the total unchanged.` and produce an import document. Inspect the source and correct inferences before approving. No automatic model invocation.
- Ask **$proofship-review** to compare REQ-02 on original versus patched using the published evidence. The tool fetches only fixed demo URLs. No private data is included in its request.

|Tool|Effect|
|---|---|
|get_contract|Read the JSON schema, assertion catalog and example.|
|analyze_requirements|Split seconds and quotes, propose deterministic scope categories. The host agent should check unsupported cases.|
|generate_acceptance_tests|Validate a document and compile bounded operation IDs or manual review. No arbitrary selectors, URLs or generated scripts.|
|inspect_evidence|Return observation and digest-checked screenshot from local build or Pages. Manual requests have no pass.|

## Reproduce in the cloud

Push reviewed synthetic changes to main or run the workflow manually. Standard Linux runners build the site, execute both variants in offline contexts, check expected failures and fixes, run MCP and browser tests, then publish dist only. Pull requests cannot deploy. No secrets, paid services, standing compute, external targets or payments. A failing assertion prevents replacement of the prior site. Commit and run IDs in evidence.json link back to source. Hashes detect mismatches, not a compromised publisher.

The reviewed fixture in public/brief.json is the input to the test compiler. To add a scenario, use synthetic data, review a matching bounded operation in tools/verify.mjs and update the expected regression set. Never copy real intake into this file.

Optional contributor reproduction on Node 24 requires npm ci, a Playwright Chromium installation (Windows uses installed Chrome), then npm run build, npm run verify, npm test and npm run smoke in order. No local reproduction is needed for viewers. The recording is synthesized. The initial request labels were reviewed manually. No claim of Astra inference or competition eligibility.
