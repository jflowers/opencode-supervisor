---
tag: release-pipeline
author: jay-flowers
category: gotcha
created_at: 2026-12-23T21:00:55Z
identity: release-pipeline-20261223T210055-jay-flowers
tier: draft
as_of: "opencode-supervisor@d1a6756a7bdf3dd45763419ffc9a3354d29aa532"
---

In repos releasing through jflowers/ship's pinned reusable workflows, a Dependabot ship-group bump is the upgrade path for release-pipeline semantics — review it as a behavior change of the local release path, not just a version string. ship v0.14.0 (b75cdbd500b23b273160103997dee113492e6a96) releases the newest green commit (not only HEAD) and refuses a HEAD whose checks are running or never ran, so a publish.yml dispatched right after a main merge is refused until that merge's checks go green; re-dispatch then (safe: a version already on npm is skipped). The two ship pins — npm-release.yml in publish.yml and deps-automerge.yml in dependabot-automerge.yml — must move together in one PR, or the automerge path and the publish path run different ship versions. Rollback for a bad bump is a git revert of the two pin lines.
