---
tag: dependency-pinning
author: jay-flowers
category: gotcha
created_at: 2027-01-01T08:02:53Z
identity: dependency-pinning-20270101T080253-jay-flowers
tier: draft
as_of: "opencode-supervisor@643515a463f1fca19da4f64ede3a96066da3d258"
evidence:
  - "dewey:.uf/artifacts/dispatch/7b34cd85-43ca-49bc-8def-0ac7bd45b0a5.json"
  - "dewey:scripts/verify-package.mjs"
  - "dewey:test/verify-package.test.ts"
---

npm treats partial version spellings — '2', '2.7', '2.7.x' — as RANGES, not exact pins, even though they start with a digit and carry no range metacharacters. A build-time gate that wants to enforce an exact-pinned dependency (e.g. a plugin SDK whose Plugin.define shape the build was tested against) must assert a complete major.minor.patch with an explicit regex like /^\d+\.\d+\.\d+(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/ — prerelease and build metadata allowed — or a partial pin slips through as a floating range, which is exactly the drift the pin exists to block.
