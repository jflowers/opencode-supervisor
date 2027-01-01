---
tag: opencode-supervisor
author: jay-flowers
category: gotcha
created_at: 2027-01-01T04:48:27Z
identity: opencode-supervisor-20270101T044827-jay-flowers
tier: draft
as_of: "jflowers/opencode-supervisor@ab05665f0"
evidence:
  - "session: verify session in opencode-supervisor repo"
  - "index.ts:2369 mode resolution reads ENV_MODE"
  - "test/audit.test.ts:2565 silentPluginInput without withCleanSupervisorEnv"
---

Running opencode-supervisor's own test suite from inside a session that the supervisor plugin itself supervises leaks OPENCODE_SUPERVISOR_MODE (and OPENCODE) into the test process: server() resolves repair-only mode from the environment tier, so 8 v1 hook-layer tests that call plugin.server() without withCleanSupervisorEnv (goal-capture, guard-block, dispose, module-import tests in test/audit.test.ts) fail with hooks.event undefined as if repair-only were intended. Scrub with `env -u OPENCODE_SUPERVISOR_MODE -u OPENCODE bun test` (and the same for npm run test:node) to replicate CI exactly. The v2 smoke harness is immune by design — its childEnv forwards only PATH, locale, proxy, and CA variables.
