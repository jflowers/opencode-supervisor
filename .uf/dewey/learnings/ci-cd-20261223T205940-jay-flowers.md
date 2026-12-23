---
tag: ci-cd
author: jay-flowers
category: gotcha
created_at: 2026-12-23T20:59:40Z
identity: ci-cd-20261223T205940-jay-flowers
tier: draft
as_of: "opencode-supervisor@d1a6756a7bdf3dd45763419ffc9a3354d29aa532"
---

In opencode-supervisor's .github/workflows/ci.yml the Gaze version is pinned in three places that must move together — the gaze job's GAZE_VERSION env, the gaze-ai-report job's `uses:` SHA plus version comment, and its gaze-version input — and the fail-closed "Check the pins agree" step (grep the uses-comment and the gaze-version input against GAZE_VERSION) turns the gaze report job red when a bump misses one. Dependabot bumps only the `uses:` reference, so its PRs arrive one-third complete against this contract. Complete the companion pin bumps (GAZE_VERSION env + gaze-version input) in the same PR; never align by rewriting the version comment backward or relaxing the check — the failing check is the tripwire working as designed.
