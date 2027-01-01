---
tag: review-dispatch
author: jay-flowers
category: gotcha
created_at: 2027-01-01T05:51:04Z
identity: review-dispatch-20270101T055104-jay-flowers
tier: draft
as_of: "opencode-supervisor@ab05665f00f754b73bb0d69f955cc1271bc0287e"
evidence:
  - "dewey:.uf/artifacts/dispatch/b504044e-9155-4ba6-bba2-b4d464102052.json"
  - "dewey:/tmp/opencode/gaze-report-local.md"
---

When /uf.unleash's code-review phase runs inside an already-child session (subagent depth 1), the gaze-reporter agent cannot run — the Task tool fails with "Subagent depth limit reached (1)". Workaround: run the gaze CLI directly with CI's exact command (gaze report ./src/... ./index.ts --analyzer gaze-analyzer-typescript --format=markdown) and carry a condensed summary in dispatch_review_runs' pre_flight_results as informational quality evidence that reaches every reviewer. Note the gaze_ci_report slot injects only into divisor-gaze-testing's prompt — when the planner scope-misses that persona (as happened on the dual-runtime change: reviewer scopes did not intersect the change's ci-cd/dependencies/documentation/standard categories), the slot has no consumer and pre_flight_results is the only channel that reaches all reviewers.
