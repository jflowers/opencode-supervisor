---
tag: node-compat
author: jay-flowers
category: context
created_at: 2026-12-31T22:15:40Z
identity: node-compat-20261231T221540-jay-flowers
tier: draft
as_of: "opencode-supervisor@4f1ffb717250b28858bd9bade48c65311a5527fa"
---

opencode-supervisor's Node fallback floor is 22.18 precisely because `npm run test:node` (node --test over the .ts test files) relies on type stripping, which Node enables by default only from 22.18. The floor is now three-way consistent: package.json declares engines.node >=22.18, the CI `test-node` job proves the suite at Node 22.18 (wired into the required `check` job alongside `test` and `gaze-gate`, so PRs, pushes, and ship's release preflight all inherit it), and AGENTS.md's testing note reads Node 22.18+. When the floor ever moves, all three must move together.
