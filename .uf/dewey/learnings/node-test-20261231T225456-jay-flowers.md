---
tag: node-test
author: jay-flowers
category: gotcha
created_at: 2026-12-31T22:54:56Z
identity: node-test-20261231T225456-jay-flowers
tier: draft
as_of: "opencode-supervisor@c0ccdd8023d6acadf90e3ef31e2949de9639ad11"
---

In `node --test` on Node 22.18, a test awaiting a promise whose only pending work is a deliberately unref'd timer gets cancelled — along with the rest of its file — because the event loop drains while the test's promise is still pending. Hold a ref'd keep-alive handle (e.g. `setInterval(() => {}, 60_000)` cleared in a `finally`) for the duration of the await, standing in for the loop-holding handle a real I/O transport keeps. Bun and newer Node keep the loop open on their own, so the failure is 22.18-specific.
