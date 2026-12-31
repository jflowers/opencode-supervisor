---
tag: node-timers
author: jay-flowers
category: gotcha
created_at: 2026-12-31T23:11:44Z
identity: node-timers-20261231T231144-jay-flowers
tier: draft
as_of: "opencode-supervisor@4bed47e3961ececb22088c7ffed150b55b1d0d2b"
---

An unref'd setTimeout that rejects the promise racing an I/O call loses its rejection when it is the Node event loop's only pending handle: the loop drains first, the timeout error is never delivered or logged, and node --test reports the remaining tests as cancelled rather than failed. Real transports hold sockets, so production hides the bug; it surfaces only under never-settling mock transports — opencode-supervisor hit it when adding a Node 22.18 CI floor leg (timer fix in PR fixing 2 of 5 sites). Fix pattern: keep timeout-race timers ref'd and clear them in a finally on every settle path, and grep for timer.unref?.() siblings before shipping a fix to any one site.
