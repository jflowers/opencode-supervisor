---
tag: github-actions
author: jay-flowers
category: gotcha
created_at: 2026-12-16T20:56:26Z
identity: github-actions-20261216T205626-jay-flowers
tier: draft
as_of: "opencode-supervisor@e12a2407309f5a1b9fe28b183100fba3e3a93086"
---

In opencode-supervisor's .github/workflows/ci.yml, the Gaze version is pinned in three places that MUST move together: the gaze job's GAZE_VERSION env (line 60), the reusable workflow's `uses:` SHA plus `# vX.Y.Z` comment (line 121), and the gaze-ai-report job's gaze-version input (line 124). The 'Check the pins agree' step (lines 71-75) fails CI when any one drifts. Dependabot bumps only the `uses:` SHA, so every Dependabot PR against this workflow needs GAZE_VERSION and gaze-version hand-bumped to match before merge. When completing such a bump, also re-check the local gaze job's pinned `go-version: \"1.25\"` (line 86) against the new Gaze release's toolchain default (the v2.9.0 reusable workflow defaults to go 1.27, and the local job builds gaze from source via `go install ...@${GAZE_VERSION}`), and confirm whether reading-stone needs a move — its two spellings (lines 61/128) are internally consistent, so the pin-agreement grep does not force it.
