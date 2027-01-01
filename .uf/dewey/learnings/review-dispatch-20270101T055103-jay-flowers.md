---
tag: review-dispatch
author: jay-flowers
category: gotcha
created_at: 2027-01-01T05:51:03Z
identity: review-dispatch-20270101T055103-jay-flowers
tier: draft
as_of: "opencode-supervisor@ab05665f00f754b73bb0d69f955cc1271bc0287e"
evidence:
  - "dewey:.uf/artifacts/dispatch/b504044e-9155-4ba6-bba2-b4d464102052.json"
---

capture_review_diff assembles untracked and git-ignored files only under the feature dir; new files created elsewhere (scripts/, test/) must be git-added before capture or the review diff silently omits them. On the opencode-supervisor dual-runtime change (branch opsx/support-opencode-v1-and-v2-from-one-pack, 2027-01-01), the first capture missed six new files — scripts/check-bun-usage.mjs, scripts/v2-smoke.mjs, test/check-bun-usage.test.ts, test/ci-check.test.ts, test/v2-adapter.test.ts, test/verify-package.test.ts — nearly 2000 lines the review council would never have seen; staging them and re-capturing produced the complete 26-file diff.
