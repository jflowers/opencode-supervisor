---
tag: dual-runtime-adapters
author: jay-flowers
category: gotcha
created_at: 2027-01-01T08:02:50Z
identity: dual-runtime-adapters-20270101T080250-jay-flowers
tier: draft
as_of: "opencode-supervisor@643515a463f1fca19da4f64ede3a96066da3d258"
evidence:
  - "dewey:.uf/artifacts/dispatch/196f50b1-e14c-4070-b96a-c3bfb68c36aa.json"
  - "dewey:.uf/artifacts/dispatch/7b34cd85-43ca-49bc-8def-0ac7bd45b0a5.json"
  - "dewey:index.ts"
  - "dewey:test/v2-adapter.test.ts"
---

In a dual-runtime plugin where the v2 entry (setup) delegates internally to the shared v1 entry (server), a module-level host-runtime marker must be assigned AFTER the delegated call returns — server()'s first statement resets the marker to 'v1', so assigning before the call clobbers the v2 value, and deferred readers (one-shot identity logs, warnings that fire on the first hook, after setup returns) then see the wrong host on both runtimes, leaving the v2-specific wording unreachable dead code that docs already claim shipped. Pin the real entry order with a regression test that drives setup() against a mock ctx and fires the first hook before asserting both wordings.
