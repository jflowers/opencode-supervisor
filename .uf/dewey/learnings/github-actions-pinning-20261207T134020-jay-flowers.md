---
tag: github-actions-pinning
author: jay-flowers
category: pattern
created_at: 2026-12-07T13:40:20Z
identity: github-actions-pinning-20261207T134020-jay-flowers
tier: draft
as_of: "opencode-supervisor@4fe912b237080b9cc38d52fde296bd9e83e2b539"
---

GitHub Actions job-level `env` cannot be shared across jobs, so a caller passing a pinned tool version to a reusable workflow must duplicate the version literal in the `with:` block. A grep-based pin-agreement check can enforce the duplicates textually, but it only validates the human-readable version comment next to a SHA — it does not resolve the SHA to the tag. Accept that as an intentional comment-only check or resolve the tag in the check itself.
