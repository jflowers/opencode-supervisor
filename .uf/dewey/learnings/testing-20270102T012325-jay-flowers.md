---
tag: testing
author: jay-flowers
category: gotcha
created_at: 2027-01-02T01:23:25Z
identity: testing-20270102T012325-jay-flowers
tier: draft
as_of: "opencode-supervisor@dd42a19c48de640e2ef7aaf99f9ea49a7611a4b9"
evidence:
  - "test/mocks.ts"
  - "test/audit.test.ts"
  - "session finding note cb25d464"
---

Running opencode-supervisor's test suite from inside a supervised OpenCode session fails 8 otherwise-passing tests: the session's OPENCODE_SUPERVISOR_MODE=repair-only (and other OPENCODE* vars) leak into the test process, legitimately flipping server() into repair-only mode, which strips hooks.event/hooks.tool that those tests assert. Run suites with `env -u OPENCODE -u OPENCODE_PID -u OPENCODE_SUPERVISOR_MODE -u OPENCODE_PERMISSION -u OPENCODE_API_KEY bun test` (or npm run test:node). CI is unaffected (clean runners). Pre-existing follow-up: 8 audit.test.ts hook-layer tests lack withCleanSupervisorEnv and should be wrapped.
