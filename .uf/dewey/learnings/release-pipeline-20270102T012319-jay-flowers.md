---
tag: release-pipeline
author: jay-flowers
category: context
created_at: 2027-01-02T01:23:19Z
identity: release-pipeline-20270102T012319-jay-flowers
tier: draft
as_of: "opencode-supervisor@dd42a19c48de640e2ef7aaf99f9ea49a7611a4b9"
evidence:
  - ".uf/artifacts/dispatch/f1df443e-eac6-4dd0-a72c-a141458eedb5.json"
  - ".github/workflows/publish.yml"
  - ".github/workflows/ci.yml"
---

In opencode-supervisor's release pipeline, publish.yml gates releases on the required `check` job's conclusion (ship's ci_checks includes "check" plus preflight CI-on-HEAD), and the check job aggregates every leg via `needs` plus explicit result assertions that fail closed on skipped/cancelled. Adding a CI leg to the check job's needs therefore extends the release gate transitively — no publish.yml edit is needed when a new leg lands (the test-v1 leg, FR-138, worked this way). Corollary: every leg wired into `check` taxes both merges and releases with its runtime cost and flake rate, so leg additions should justify their wall time.
