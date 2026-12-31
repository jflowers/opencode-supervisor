---
tag: github-actions
author: jay-flowers
category: context
created_at: 2026-12-31T22:54:57Z
identity: github-actions-20261231T225457-jay-flowers
tier: draft
as_of: "opencode-supervisor@c0ccdd8023d6acadf90e3ef31e2949de9639ad11"
---

actions/setup-node resolves a partial version spec like "22.18" to the newest matching patch release from its manifest, not to 22.18.0. A CI job meant to test a documented runtime floor therefore proves the floor's minor line, while an `engines` range like ">=22.18" admits the untested .0 patch. Pin the full version when the exact floor patch matters; otherwise note the granularity in the job comment.
