---
tag: ci-cd
author: jay-flowers
category: pattern
created_at: 2026-12-30T16:06:31Z
identity: ci-cd-20261230T160631-jay-flowers
tier: draft
as_of: "opencode-supervisor@e65d4e57ce13c54dc2528d1f822d55fa31056b56"
---

In a baseline-comparison CI gate, a job whose only purpose is to produce the baseline artifact must gate on the artifact's presence, not on the baseline's test success. Default GitHub Actions step semantics skip a job's remaining steps when one fails, so a red or flaky base branch starves the gate of its baseline, the gate fails closed on the missing artifact, and the required check goes red on every open PR — including the PR that would fix the base branch, leaving no in-policy recovery. Tolerate the baseline run's test failure (`continue-on-error: true` on the test step) and keep the artifact pipeline fail-closed instead: a run that produced no coverage fails the stage step's plain copy or the upload's `if-no-files-found: error`, which is the boundary the spec actually names (missing/0% coverage), and a red base branch remains visible on the base branch's own push runs.
