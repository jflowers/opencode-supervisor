---
tag: ci-cd
author: jay-flowers
category: gotcha
created_at: 2026-12-30T15:52:29Z
identity: ci-cd-20261230T155229-jay-flowers
tier: draft
as_of: "opencode-supervisor@1e52dddb191a575eb252e809f123ce43ccef9c40"
---

When a required CI check consumes a baseline artifact that a second job produces by running the test suite at the PR's base commit, decouple the base job's test result from its artifact upload. Without `if: always()` (or continue-on-error) on the stage/upload steps, a red or flaky base run starves the gate of the baseline and reds the required check on every PR — including the one that fixes main — so recovery requires bypassing branch protection. Keep the no-coverage case failing (`if-no-files-found: error`): failing base tests should only warn when they still wrote coverage (unbound-force's base-coverage design for the same reusable gaze gate), and Bun writes lcov coverage even on a completed-but-failing run, so the artifact is usually still available.
