---
tag: opencode-compat
author: jay-flowers
category: gotcha
created_at: 2027-01-01T05:30:47Z
identity: opencode-compat-20270101T053047-jay-flowers
tier: draft
as_of: "opencode-supervisor@ab05665f00f754b73bb0d69f955cc1271bc0287e"
evidence:
  - "/tmp/opencode/manual-install-72/probe-summary.txt"
  - "scripts/v2-smoke.mjs"
  - "test/external-access.test.ts"
  - "openspec/changes/support-opencode-v1-and-v2-from-one-pack/specs/opencode-compat/spec.md"
---

OpenCode v1 and v2 expose plugin-registered tools differently, so dual-host probes must assert each host's own exposure. v1 offers plugin tools (report, recall, request_audit, remind_me, forget_reminder) directly in the model request's top-level tools array. v2 does NOT list transform-registered plugin tools there — only host tools appear — they are reachable through the execute tool's tools.* namespace (which is why scripts/v2-smoke.mjs's baseline calls `await tools.report(...)` inside execute). The strings "tools.report"/"tools.recall"/"tools.request_audit" that the v2 smoke asserts appear in v2-host message scaffolding, not in the supervisor's memo or source.
