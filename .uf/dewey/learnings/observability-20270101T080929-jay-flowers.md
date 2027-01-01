---
tag: observability
author: jay-flowers
category: gotcha
created_at: 2027-01-01T08:09:29Z
identity: observability-20270101T080929-jay-flowers
tier: draft
as_of: "opencode-supervisor@346681922d063d21cd69d45357d3759c8491927d"
---

When a plugin host drops its logging API and a fallback routes diagnostics to console.log, the messages land on process stdout — the same stream `opencode run` prints its transcript to — so plugin info lines interleave with machine-parsed output. Route fallback diagnostics to stderr, where warn/error already go, and document the channel change in the README so automation users can predict where logs go.
