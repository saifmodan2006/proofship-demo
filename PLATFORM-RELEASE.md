# Platform edition release boundaries

The goal is affordable, evidence-backed software acceptance testing for developers and agencies, without requiring paid model APIs or a hosted browser runner.

| Capability | Distribution | Boundary |
|---|---|---|
| Multi-project planning and report inspection | Public Pages | Synthetic/redacted data only; local browser drafts |
| Offline HTML comparison | Local CLI | Trusted, self-contained fixtures |
| Authorized staging comparison | Local CLI | Same-origin GET/HEAD only; no credentials, redirects, or arbitrary commands |
| AI plan drafting | Local MCP | Human review required; no execution |
| Visual test builder and local Chrome recorder | Public Pages / unpacked MV3 | Review blank input values and outcome; single document, no broad host permissions |
| ShipWitness engineering evidence | Local bridge + public metadata UI | Native v0.2.0, source digests, explicit revision and reviewer policy; no signed attestation |
| Recording preparation | Local FFmpeg + optional signed-in Codex | Review cue candidates; plan capacity required |
| GitHub summary | Local CLI + synthetic CI | Review before posting; no client details by default |
| Accounts and project access | Loopback-only SQLite team service | Local accounts, hashed passwords, invitations, owner/editor/viewer roles |
| Invite-only hosted team pilot | Separate Worker/D1 deployment package (not deployed) | GitHub identity, pilot allowlist, tenant roles, encrypted plans/reports, revision checks, backup and recovery, rate bounds and retention |
| Payments and commercial SaaS | Not activated | Requires separately authorized provider/account and verified commercial hosting |

## Verification gates
- Build, strict TypeScript, synthetic browser comparisons, model benchmark replay, smoke and accessibility checks.
- Offline and staging test isolation: blocked network requests, redirects, POSTs and external origins, screenshot integrity and regressions.
- Local team access controls: one-time setup, invite redemption, session revocation, CSRF/origin check, membership, role changes and UI.
- No real client content, billing details or credentials in CI or GitHub Pages.

## Hosted SaaS release gates not yet met
This release is a local-first working developer platform with a public demo, not a generally available commercial, internet-accessible team SaaS. The v2.2 source branch prepares a separate hosted pilot, but real account provisioning is not authorized. The next release gate requires confirmation of a budget-capped commercial host; hosted TLS and OAuth verification, independent tenant-isolation review, actual load and backup/recovery rehearsal; incident response and availability objectives; privacy and retention policies; and optional, separately authorized billing. Cost and service terms must be established before enabling a metered provider. Payments are deliberately not simulated as real subscriptions.
