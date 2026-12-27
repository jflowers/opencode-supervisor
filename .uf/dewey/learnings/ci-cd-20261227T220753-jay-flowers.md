---
tag: ci-cd
author: jay-flowers
category: gotcha
created_at: 2026-12-27T22:07:53Z
identity: ci-cd-20261227T220753-jay-flowers
tier: draft
as_of: "opencode-supervisor@34fbb5f7c4cc5d71eaa2630e63de37643cf99ba4"
---

A quality gate placed inside a required CI job starves its own diagnostics: downstream report jobs declared with `needs: <required job>` are skipped exactly when the gate fails, and anything the gate redirected to $RUNNER_TEMP dies with the runner. A gate's failure path must echo or upload the detail it computed (log dump or an `if: failure()` artifact), or contributors must reproduce the whole toolchain locally to learn which function failed.
