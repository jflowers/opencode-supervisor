---
tag: opencode-supervisor
author: jay-flowers
category: gotcha
created_at: 2027-01-01T04:38:32Z
identity: opencode-supervisor-20270101T043832-jay-flowers
tier: draft
as_of: "opencode-supervisor@ab05665f00f754b73bb0d69f955cc1271bc0287e"
evidence:
  - "index.ts:4227 (delete hooks.event in repair-only mode, pre-existing at HEAD:4100)"
  - "test/mocks.ts:56 withCleanSupervisorEnv"
  - ".github/workflows/ci.yml test/test-node env XDG_CONFIG_HOME isolation"
---

Running opencode-supervisor's test suite on a shell that exports OPENCODE_SUPERVISOR_MODE=repair-only fails 8 hook-layer tests in test/audit.test.ts (plugin.server returns hooks without event/tool because repair-only mode deletes them — pre-existing behavior): 'plugin module imports cleanly', 'tool.execute.before blocks reward hacking', and the six chat.message goal-capture tests. The failures look like a v1 regression but are environmental: the env tier of the config precedence chain reads the developer's own supervisor configuration. CI is unaffected (runners set no supervisor env; they also isolate XDG_CONFIG_HOME to .ci-xdg). Run local verification with the variable cleared — env -u OPENCODE_SUPERVISOR_MODE bun test / npm run test:node — as task 7.1's full-suite check must. The 8 tests predate withCleanSupervisorEnv (test/mocks.ts) and don't use it; wrapping them would close the isolation gap.
