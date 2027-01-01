---
tag: opencode-compat
author: jay-flowers
category: gotcha
created_at: 2027-01-01T05:30:46Z
identity: opencode-compat-20270101T053046-jay-flowers
tier: draft
as_of: "opencode-supervisor@ab05665f00f754b73bb0d69f955cc1271bc0287e"
evidence:
  - "/tmp/opencode/manual-install-72/probe-summary.txt"
  - "scripts/v2-smoke.mjs"
  - "openspec/changes/support-opencode-v1-and-v2-from-one-pack/tasks.md"
---

When manually probing one plugin tarball against both OpenCode host versions, give each host its own isolated HOME/XDG_DATA_HOME tree. The v1 and v2 binaries write incompatible database schemas into the same data dir, and the second host to start aborts before loading any plugin with "Database is not empty and has no session table". scripts/v2-smoke.mjs never hits this because it boots only one host; a dual-host probe (task 7.2 of support-opencode-v1-and-v2-from-one-pack) must parameterize the childEnv isolation per scenario.
