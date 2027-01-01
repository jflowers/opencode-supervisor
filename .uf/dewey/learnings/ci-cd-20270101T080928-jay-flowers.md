---
tag: ci-cd
author: jay-flowers
category: pattern
created_at: 2027-01-01T08:09:28Z
identity: ci-cd-20270101T080928-jay-flowers
tier: draft
as_of: "opencode-supervisor@346681922d063d21cd69d45357d3759c8491927d"
---

To keep a GitHub Actions aggregation job (a single required `check` conclusion that branch rulesets and release preflight hang off) honest as legs are added, extract and execute the workflow's own run script in node:test against scenario inputs instead of restating the logic in the test. Restated copies keep passing while the workflow drifts; asserting against the extracted script pins the contract with one source of truth (opencode-supervisor's test/ci-check.test.ts does this for ci.yml's check job).
