---
tag: v2-adapter
author: jay-flowers
category: gotcha
created_at: 2027-01-02T01:23:24Z
identity: v2-adapter-20270102T012324-jay-flowers
tier: draft
as_of: "opencode-supervisor@dd42a19c48de640e2ef7aaf99f9ea49a7611a4b9"
evidence:
  - "openspec/changes/fix-false-v2-errors-in-v1-terminal-app/design.md"
  - "/tmp/opencode/v2-ctx-probe/"
  - "decision 5cdd38ac-99ac-4595-9dce-04635a4590b8 (question-tool)"
  - "index.ts"
---

The OpenCode 2.7.0 v2 plugin-context (the ctx passed to a plugin's setup()) has NO `client` property: own-property list, `in` operator, and descriptor all confirm absence. Its identity domains are `location` (non-null object with a string `directory`, carrying a class prototype — plain-object checks reject it, so use isObjectLike) and `app` ({name, version, channel}). The OpenCode 1.19.0 v1 terminal ctx carries nine reduced domains (options, agent, aisdk, catalog, command, integration, plugin, reference, skill) and NO location, NO app, NO registration domains. opencode-supervisor's isV2Context guard (FR-134) therefore verifies on location.directory + app, not client — the spec originally required ctx.client, which would have made the guard always-false and silently killed supervision on every real v2 host. Deriving identity predicates from SDK types without probing the real pinned binaries is the root cause; probe first.
