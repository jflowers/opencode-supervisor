---
tag: documentation
author: jay-flowers
category: gotcha
created_at: 2027-01-01T08:02:49Z
identity: documentation-20270101T080249-jay-flowers
tier: draft
as_of: "opencode-supervisor@643515a463f1fca19da4f64ede3a96066da3d258"
evidence:
  - "dewey:.uf/artifacts/dispatch/5dbf7360-3c03-4995-a427-728964bf69e3.json"
  - "dewey:README.md"
  - "dewey:CHANGELOG.md"
---

A fail-open facade that permanently rejects a capability (e.g. config.get on a host with no config domain) keeps every pre-existing 'transient failure' message and doc claim alive on the new host, where the failure is permanent. Enumerate the facade's capability collapses in user-facing compatibility docs — not only in code JSDoc and structured reports — and give permanent failures host-specific wording so operators don't wait for a retry that can't succeed.
