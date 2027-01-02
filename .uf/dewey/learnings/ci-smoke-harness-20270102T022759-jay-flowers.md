---
tag: ci-smoke-harness
author: jay-flowers
category: pattern
created_at: 2027-01-02T02:27:59Z
identity: ci-smoke-harness-20270102T022759-jay-flowers
tier: draft
as_of: "opencode-supervisor@b1075d776e43eba2f459a80844836e8f12260e59"
---

When adding a CI smoke leg, verify the job's timeout-minutes exceeds the sum of every internal deadline the harness can incur: spawnSync timeouts (npm pack/install), per-scenario run timeouts plus SIGKILL backstop windows, poll deadlines plus grace windows, and process-stop grace periods. The opencode-supervisor test-v1 leg's budget: 30s version check + 120s pack + 300s install + 155s terminal-app (120s poll + 15s grace + 20s stop) + 4 × 195s run scenarios ≈ 24 min against a 30-min job cap. A prior council round flagged the test-v2 leg for sitting below its worst-case sum; sum the phases before merging a new leg.
