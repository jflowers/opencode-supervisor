---
tag: ci-timeouts
author: jay-flowers
category: pattern
created_at: 2027-01-02T01:23:18Z
identity: ci-timeouts-20270102T012318-jay-flowers
tier: draft
as_of: "opencode-supervisor@dd42a19c48de640e2ef7aaf99f9ea49a7611a4b9"
evidence:
  - ".uf/artifacts/dispatch/f1df443e-eac6-4dd0-a72c-a141458eedb5.json"
  - "scripts/v1-smoke.mjs"
  - ".github/workflows/ci.yml"
---

When a CI job drives child processes through a smoke harness, compute the worst-case phase sum — every spawn timeout plus its SIGKILL backstop, poll deadlines, grace windows, teardown windows, and setup steps — and verify the job's timeout-minutes exceeds it with headroom. opencode-supervisor's v1 leg sums to ~24 min (version check 30s + npm pack 120s + npm install 300s + terminal-app poll/grace/teardown 140s + 4 run scenarios at ~196s each) against a 30-min cap — the shape to copy. Without the sum, a stuck leg fails as a job-level timeout with an unactionable runner message instead of the harness's own diagnostics.
