---
tag: review-process
author: jay-flowers
category: gotcha
created_at: 2026-12-31T22:04:52Z
identity: review-process-20261231T220452-jay-flowers
tier: draft
as_of: "jflowers/opencode-supervisor@4f1ffb717250b28858bd9bade48c65311a5527fa"
---

Stale git tracking refs distort the /uf.unleash review diff when local main carries commits the origin/main ref predates: capture_review_diff resolves its base offline (upstream/main, then origin/main, then main, no network), so a stale tracking ref at an older SHA yields a base that is still an ancestor of HEAD — not "diverged" — and the captured diff would sweep in already-pushed main commits plus the pipeline's own change. Fix the base before capturing: git ls-remote origin refs/heads/main confirms the true remote tip, then git fetch origin main aligns the tracking refs, and the capture falls into uncommitted-local mode with HEAD equal to the base, producing a diff of only the working-tree change. Applied on branch quick/constitution-v2-changelog-entry (2026-12-31): after the fetch, the review diff was exactly the two-line CHANGELOG.md edit instead of roughly two hundred files of unrelated main history.
