---
tag: ci-cd
author: jay-flowers
category: gotcha
created_at: 2026-12-31T23:50:57Z
identity: ci-cd-20261231T235057-jay-flowers
tier: draft
as_of: "opencode-supervisor@cd6557e9574bee7b27e63f6ff7f94b3f1acfd8bf"
---

In opencode-supervisor the bun test --coverage command masks exit codes (returns 0 even with 8 failing tests), while plain bun test correctly returns 1, so CI's COVERAGE_COMMAND hides pre-existing failures; classifying failures against a main-branch baseline worktree correctly identified all 8 failures as pre-existing and allowed the quick-tier hard-gate to pass without entering the fix loop.
