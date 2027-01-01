---
tag: documentation
author: jay-flowers
category: pattern
created_at: 2027-01-01T05:50:17Z
identity: documentation-20270101T055017-jay-flowers
tier: draft
as_of: "opencode-supervisor@ab05665f00f754b73bb0d69f955cc1271bc0287e"
evidence:
  - "dewey:.uf/artifacts/dispatch/b504044e-9155-4ba6-bba2-b4d464102052.json"
  - "dewey:README.md#section-7"
  - "dewey:index.ts#writeV2LogEntry"
---

When this repo added a second host runtime (OpenCode v2 alongside v1), a universal README claim became false without any code being wrong: Section 7 still says all supervisor diagnostics go to the OpenCode log and 'never to stdout/stderr', but v2's ctx exposes no logging API, so the adapter routes every diagnostic to the process console (writeV2LogEntry). When a PR adds a platform, host, or transport variant, grep the operator docs for absolute claims ('never', 'always', 'all', 'only') about that dimension and qualify each one per variant — and verify the variant-differences section actually enumerates the divergence.
