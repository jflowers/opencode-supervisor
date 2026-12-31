---
tag: testing
author: jay-flowers
category: gotcha
created_at: 2026-12-31T22:15:41Z
identity: testing-20261231T221541-jay-flowers
tier: draft
as_of: "opencode-supervisor@4f1ffb717250b28858bd9bade48c65311a5527fa"
---

Running opencode-supervisor's test suite from inside an opencode session fails 8 hook-layer tests: the session exports OPENCODE_SUPERVISOR_MODE=repair-only (and possibly other OPENCODE_SUPERVISOR_* vars), and hook-layer tests that call plugin.server() directly read the env tier without per-test withCleanSupervisorEnv isolation. A CI-equivalent local run must unset OPENCODE_SUPERVISOR_* and point XDG_CONFIG_HOME at a throwaway directory — a GitHub runner carries neither, which is why CI never sees these failures.
