---
tag: ci-cd
author: jay-flowers
category: gotcha
created_at: 2026-12-31T22:04:50Z
identity: ci-cd-20261231T220450-jay-flowers
tier: draft
as_of: "jflowers/opencode-supervisor@4f1ffb717250b28858bd9bade48c65311a5527fa"
---

Local test runs of the opencode-supervisor suite fail 8 hook-layer tests (629 of 637 pass under bun test) whenever the environment variable OPENCODE_SUPERVISOR_MODE=repair-only is set: the plugin's mode resolution honors the variable (environment tier wins over config files and the 'full' default), and repair-only mode deletes hooks.event and hooks.tool from the object plugin.server() returns, so tests asserting on hooks.event — e.g. 'plugin module imports cleanly and exports the PluginModule entry' and the chat.message goal-capture family — see undefined. This is environmental, never a code regression: the same 8 tests fail at a clean HEAD baseline worktree, and the exact CI coverage command (bun test --coverage --coverage-reporter=lcov with XDG_CONFIG_HOME isolated) passes 637/637 under env -u OPENCODE_SUPERVISOR_MODE. CI's test job sets only XDG_CONFIG_HOME, so the variable never exists there. Diagnose this failure shape by running env | grep SUPERVISOR before touching any code, and re-run with the variable unset to match CI. Found while running the quick-tier pre-flight hard gate for the constitution-v2-changelog-entry change (branch quick/constitution-v2-changelog-entry, 2026-12-31), where a one-line CHANGELOG.md edit could not plausibly cause test failures.
