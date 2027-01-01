---
tag: opencode-compat
author: jay-flowers
category: gotcha
created_at: 2027-01-01T08:09:28Z
identity: opencode-compat-20270101T080928-jay-flowers
tier: draft
as_of: "opencode-supervisor@346681922d063d21cd69d45357d3759c8491927d"
---

When an adapter facade replaces a host client surface, per-call fail-open paths designed for transient failures become permanent failures whenever the facade method always rejects. In opencode-supervisor's v2 adapter, the facade's config.get always throws, so the derived host-model lookup can never resolve and the LLM peer audit degrades to invariants-only — while the deduped warn still says it "will retry on the next event". Audit every fail-open call site a facade reimplements: if the failure is structural, convert it into a named, documented degradation state instead of transient-error wording.
