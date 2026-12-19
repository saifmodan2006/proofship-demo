---
name: proofship-release-review
description: Review combined ProofShip acceptance and ShipWitness engineering evidence for a declared candidate revision without executing commands or approving releases.
---

Ask for the operator-reviewed candidate revision and required engineering checks. Use get_combined_review_schema and review_combined_report on the supplied combined metadata. Report both acceptance and engineering outcomes, any missing checks, revision mismatches, and the decision reasons. Metadata may be edited; the MCP does not rehash original files or attest to the deployed revision. Require a human to inspect the source runs, policy and actual candidate, even when review-ready. Never infer approval, execute an unreviewed plan, deploy, or expose logs or private evidence.
