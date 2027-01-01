---
tag: opencode-supervisor
author: jay-flowers
category: gotcha
created_at: 2027-01-01T05:05:12Z
identity: opencode-supervisor-20270101T050512-jay-flowers
tier: draft
as_of: "opencode-supervisor@ab05665f00f754b73bb0d69f955cc1271bc0287e"
---

Running opencode-supervisor's test suite from inside a supervised OpenCode session fails 8 hook-layer tests in test/audit.test.ts (goal capture, reward-hacking block, plugin-module export, dispose) when the ambient environment sets OPENCODE_SUPERVISOR_MODE=repair-only — the workspace's own supervisor plugin state leaks into the test runner, server() resolves repair-only mode from the env tier, and the v1 hook map legitimately drops the supervision hooks (event, memo transform, console tool map), so assertions on hooks.event fail. It is not a code regression: scrub the variable (env -u OPENCODE_SUPERVISOR_MODE bun test / npm run test:node) and the full suite passes 695/695 on both runners. GitHub Actions is unaffected (clean env).
