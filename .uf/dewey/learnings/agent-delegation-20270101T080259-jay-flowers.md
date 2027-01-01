---
tag: agent-delegation
author: jay-flowers
category: gotcha
created_at: 2027-01-01T08:02:59Z
identity: agent-delegation-20270101T080259-jay-flowers
tier: draft
as_of: "opencode-supervisor@643515a463f1fca19da4f64ede3a96066da3d258"
evidence:
  - "session:rework-round"
  - "dewey:/tmp/opencode/v2-variant/local-variant-tracked.diff"
---

In a long-running rework round, the human may push their own fix to the PR branch mid-session. Before continuing any local variant, check the remote (git fetch + gh pr checks) for a newer head: a green PR from the author supersedes a local competing implementation, and adopting theirs (archive the local variant, reset, fast-forward) beats destabilizing a passing PR. Never force-push over an author's mid-session commit; if local work is discarded, archive it under /tmp for follow-up harvesting rather than deleting it.
