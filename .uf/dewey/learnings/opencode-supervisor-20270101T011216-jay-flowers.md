---
tag: opencode-supervisor
author: jay-flowers
category: gotcha
created_at: 2027-01-01T01:12:16Z
identity: opencode-supervisor-20270101T011216-jay-flowers
tier: draft
as_of: "jflowers/opencode-supervisor@ab05665f00f754b73bb0d69f955cc1271bc0287e"
evidence:
  - "dewey:test/mocks.ts#withCleanSupervisorEnv"
  - "dewey:index.ts#ENV_MODE"
  - "session:opencode-supervisor task 2.3 verification"
---

opencode-supervisor test suites must run with host supervisor knobs scrubbed: eight audit.test.ts hook-layer tests (goal capture x5, reward-hacking block, dispose, PluginModule entry) do not call withCleanSupervisorEnv, so a shell running under the supervisor plugin itself (OPENCODE_SUPERVISOR_MODE=repair-only set, real ~/.config/opencode/supervisor/config.json present) makes server() register only repair wiring and all eight fail — with or without any working-tree change. Verify v1 suites CI-style: env -u OPENCODE_SUPERVISOR_MODE XDG_CONFIG_HOME=$(mktemp -d) bun test (and the same for npm run test:node); both then pass 637/637.
