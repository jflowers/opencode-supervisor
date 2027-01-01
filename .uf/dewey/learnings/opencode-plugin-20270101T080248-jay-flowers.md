---
tag: opencode-plugin
author: jay-flowers
category: gotcha
created_at: 2027-01-01T08:02:48Z
identity: opencode-plugin-20270101T080248-jay-flowers
tier: draft
as_of: "opencode-supervisor@643515a463f1fca19da4f64ede3a96066da3d258"
evidence:
  - "dewey:.uf/artifacts/dispatch/5dbf7360-3c03-4995-a427-728964bf69e3.json"
  - "dewey:index.ts"
  - "session:rework-round"
---

When a v1→v2 compatibility facade reimplements a bounded API over an unbounded host API, every bounded call site silently inherits the unbounded cost: call-site comments describing the bound keep describing the old host. Re-verify per-call-site cost bounds through the facade, and remember small-transcript smoke tests prove nothing about long-session cost.
