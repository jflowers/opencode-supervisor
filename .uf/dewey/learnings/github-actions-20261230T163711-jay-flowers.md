---
tag: github-actions
author: jay-flowers
category: pattern
created_at: 2026-12-30T16:37:11Z
identity: github-actions-20261230T163711-jay-flowers
tier: draft
as_of: "opencode-supervisor@dd3dae0e7f5d8a4ecce4f858b306787756877638"
---

To gate PRs on base-vs-head coverage without failing every open PR when the base branch is red: give the base job's test step continue-on-error: true (a failing bun test run still writes coverage/lcov.info), keep the artifact upload strict with if-no-files-found: error, and let the gate fail closed on the missing artifact. Base test success then decouples from coverage availability — a red base still gets scored, while a base that produced no coverage blocks the merge.
