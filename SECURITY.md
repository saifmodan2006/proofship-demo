# Security boundaries and review

Report concerns privately through the repository owner's GitHub contact channel. Keep client recordings, identifiers, secrets and exploit details out of public issues and Actions logs.

## December 15 review

- Checked npm's complete dependency tree with npm audit. No known advisories were returned at review time. The lockfile includes the accessibility scanner as a development dependency. This is a point-in-time check.
- Pinned four Actions to commit IDs. Build permissions are read only. Deploy permissions belong to the main-branch deployment job. Pull requests cannot publish. CI does not start a model session. Static assets are copied from an explicit allowlist.
- Playwright uses fixed HTML, offline contexts and a bounded operation catalog. No URL, selector or JavaScript in a submitted brief is executable. The private plan runner does not accept CI execution. Test fixtures must still be trusted.
- Browser imports allow at most 100 KB of JSON and trusted MP4/WebM attachments up to 50 MB. Approvals are derived from validated local history on reload. History is editable by the device owner and does not authenticate a client. No hosted tenant isolation. Other projects on this Pages origin may access IndexedDB. Do not store private data here.
- The UI checks matching run IDs, commit, document digest and expected evidence paths. The viewer and MCP server check PNG hashes. Browser JSON reports are recorded manifests, not independently signed certificates. A compromised publisher can replace both files and hashes.
- The optional analyzer runs locally using Codex's official app-server connection. Do not submit untrusted media or confidential sources. Use a dedicated trusted agent environment and only included plan usage. Do not expose the stdio server as a public execution endpoint.
- Regression checks cover forged outcomes, unrecognized assertions, contradictory approvals, altered evidence paths, rejected JSON and report separation. This internal review is not a penetration test, an independent audit or a compliance certification.

## Custom offline project verification

The local custom runner accepts a strict, size-bounded plan with unique case IDs, simple element IDs, a bounded viewport and seven allowlisted action types. It consumes only three fixed input files; symlinked or oversized input files are rejected. A human must explicitly confirm the local plan; the CLI rejects this mode in CI. The bundled synthetic example may run in CI. Each case uses a fresh offline Playwright context with network requests aborted, WebSockets closed and service workers blocked. Uncaught page errors and unavailable screenshots prevent an overall pass.

Only use trusted self-contained synthetic HTML: fixture scripts execute in Chromium, and the runner is not a sandbox for malicious input or a security certification. Local reports and screenshot hashes provide traceability, not signatures, privacy protection or client acceptance. Custom runs remain in the ignored `.local/` directory and are separate from the public demo manifest.
