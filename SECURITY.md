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

## Platform edition security boundaries

- Staging execution is an operator-reviewed local-only task. The plan cannot declare URLs. Separate target configuration is restricted to HTTPS or literal 127.0.0.1 HTTP and excludes credentials, queries and fragments. Fresh unauthenticated browser contexts block non-GET/HEAD requests and cross-origin traffic; routed requests explicitly disable redirect following. Trusted staging targets only: this is not an adversarial-code or SSRF isolation service, nor a claim that GET is side-effect free.
- The public project workspace stores only local drafts and validates imported report structure, exact plan hash, expected assertion sequence and selected PNG hashes. Matching hashes demonstrate consistency, not authenticity or independent client sign-off. No private material should be entered on the shared Pages origin.
- The local team API binds only to loopback, accepts mutations only from its exact origin and validates the Host header, password lengths, membership and project plans. Passwords use salted scrypt; invitations and session tokens are stored as hashes with expiration, and session cookies are HttpOnly and SameSite=Strict. It serves HTTP on loopback only. Privileged local processes can access the database; the database is not encrypted at rest. Account recovery, MFA, remote access, monitoring, production rate limits and encrypted backup recovery are outside this release.
- Video preparation is bounded to trusted, redacted MP4 inputs, under 50 MB and 120 seconds. Candidate boundaries are review suggestions, not confirmed utterances. Fresh model use requires an authorized local agent and sufficient included allowance. Neither public Pages nor CI invokes models.
- GitHub Actions exercises synthetic fixtures and emits a summary without client data. Report import and summary generation never automatically approve releases.

### Hosted pilot candidate (not deployed)

The separate Worker/D1 package is invite-only, uses GitHub public identity with exact-origin checks, single-use OAuth state and PKCE, hashed bounded sessions, workspace-scoped roles and encrypted acceptance plans and combined reports. It is not end-to-end encrypted and does not run browser tests or hold raw screenshot/log evidence. No paid billing or real merchant integration is enabled. The schema, test harness and operator deployment/recovery gates are documented in [cloud/DEPLOYMENT.md](cloud/DEPLOYMENT.md). Only locally simulated provider responses and synthetic data are tested; hosted MFA posture, TLS, service limits, real provider sign-in, database recovery and independent security review require verification before real users. Do not expose the loopback-only local team server to the Internet.
