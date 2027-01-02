---
tag: ci-smoke-harness
author: jay-flowers
category: pattern
created_at: 2027-01-02T02:27:58Z
identity: ci-smoke-harness-20270102T022758-jay-flowers
tier: draft
as_of: "opencode-supervisor@b1075d776e43eba2f459a80844836e8f12260e59"
---

A negative-output CI assertion (a smoke leg asserting a host printed no error lines) is vacuous unless paired with a positive liveness proof. The opencode-supervisor v1 leg polls the terminal app's server for the supervisor's five registered tools before asserting quiet, so a load that never happens fails the leg through the poll deadline instead of passing the quiet check on empty output. Mirror this pairing whenever a CI gate asserts the absence of output.
