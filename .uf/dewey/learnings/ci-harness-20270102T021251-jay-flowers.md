---
tag: ci-harness
author: jay-flowers
category: gotcha
created_at: 2027-01-02T02:12:51Z
identity: ci-harness-20270102T021251-jay-flowers
tier: draft
as_of: "opencode-supervisor@d306d0fc39bfd6ae2b117c466e4b647d1955c5d0"
---

In Node smoke-test harnesses, an http.Server bind failure (EADDRINUSE) is delivered as an asynchronous 'error' event on the server object, not a rejection of the promise wrapping server.listen — with no 'error' listener the process dies of an uncaught exception that a top-level main().catch never sees, so the harness's own ::error:: diagnostics and kept-work-dir hint never print. Both opencode-supervisor smoke legs (scripts/v2-smoke.mjs, scripts/v1-smoke.mjs startMock) currently share this gap: fail-closed, but opaque. Attach an 'error' listener that rejects/fails through the harness's own path when adding harnesses with fixed ports.
