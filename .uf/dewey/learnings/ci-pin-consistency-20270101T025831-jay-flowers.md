---
tag: ci-pin-consistency
author: jay-flowers
category: gotcha
created_at: 2027-01-01T02:58:31Z
identity: ci-pin-consistency-20270101T025831-jay-flowers
tier: draft
as_of: "opencode-supervisor@ab05665f00f754b73bb0d69f955cc1271bc0287e"
evidence:
  - ".github/workflows/ci.yml"
---

In the opencode-supervisor CI workflow, grep-based pin-consistency checks (the agree() idiom from the gaze pins) MUST state the expected pin shape as a literal regex, never derive it from the pinned value: a workflow env value comes from the very file line the check greps, so an agree() comparison against ${VAR} is circular and happily passes malformed pins (a v-prefixed version pin agreed with itself). Literal shapes ([0-9]+\.[0-9]+\.[0-9]+ for a version, [0-9a-f]{64} for a SHA256) plus an exact copy count (1 for single-copy pins a regular job reads from workflow env, 2 for reusable-workflow copies) give the check teeth. Found while implementing FR-127's v2 binary pin check (task 5.1, support-opencode-v1-and-v2 change): the v-prefix mutation only failed after the version pin's expected shape switched from the env-derived value to a literal.
