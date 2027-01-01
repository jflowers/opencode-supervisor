---
tag: opencode-supervisor
author: jay-flowers
category: gotcha
created_at: 2027-01-01T02:22:56Z
identity: opencode-supervisor-20270101T022256-jay-flowers
tier: draft
as_of: "jflowers/opencode-supervisor@ab05665f0"
evidence:
  - "dewey:test/mocks.ts"
  - "dewey:index.ts"
  - "dewey:test/external-access.test.ts"
---

Running opencode-supervisor's test suite from inside a supervised opencode session fails 8 audit.test.ts tests (hooks.event undefined, goal capture undefined, reward-hacking block missing) because the ambient environment carries OPENCODE_SUPERVISOR_MODE=repair-only — the host sets it so the plugin supervising the session does not steer it. Tests that call plugin.server(silentPluginInput()) without env isolation resolve the env tier and switch to repair-only, which deletes hooks.event and hooks.tool (index.ts repairOnly branch). CI is unaffected (no such variable). Verify locally with `env -u OPENCODE_SUPERVISOR_MODE bun test`. Tests wrapped in withCleanAccessEnv / withCleanSupervisorEnv are immune. Fixing the 8 exposed tests would rewrite existing harness, which FR-126 forbids (additive only).
