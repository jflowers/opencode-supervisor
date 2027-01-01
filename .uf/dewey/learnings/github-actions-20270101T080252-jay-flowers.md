---
tag: github-actions
author: jay-flowers
category: pattern
created_at: 2027-01-01T08:02:52Z
identity: github-actions-20270101T080252-jay-flowers
tier: draft
as_of: "opencode-supervisor@643515a463f1fca19da4f64ede3a96066da3d258"
evidence:
  - "dewey:.uf/artifacts/dispatch/7b34cd85-43ca-49bc-8def-0ac7bd45b0a5.json"
  - "dewey:test/ci-check.test.ts"
  - "dewey:.github/workflows/ci.yml"
---

A required GitHub check that aggregates other jobs must run with `if: always()` and explicitly fail on skipped/cancelled legs, because GitHub counts a skipped required check as passing — a leg that silently drops out of the aggregation stops gating both PRs and releases. Pin the contract in tests by extracting the workflow's actual aggregation script (parsing the `run: |` block out of the YAML) and executing it verbatim with workflow-shaped env inputs, rather than restating a copy that keeps passing while the real workflow drifts.
