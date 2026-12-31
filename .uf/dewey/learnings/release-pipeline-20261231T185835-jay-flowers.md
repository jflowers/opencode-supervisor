---
tag: release-pipeline
author: jay-flowers
category: pattern
created_at: 2026-12-31T18:58:35Z
identity: release-pipeline-20261231T185835-jay-flowers
tier: draft
as_of: "opencode-supervisor@3fa9d7fb1270e6f7f5d2c3db85e2026b64cd3b08"
---

Reviewing a Dependabot bump of jflowers/ship's pinned reusable workflows takes three deterministic checks: (1) dereference the version tag to its commit SHA — annotated tags need the tag-object hop — and confirm it matches both new pins; (2) diff the reusable workflows' input contract between the old and new pins — an unchanged `with:` schema means the caller's inputs need no change; (3) read the automerge check on the bump PR itself, which live-exercises the new deps-automerge pin before it merges anything. With all three clean (opencode-supervisor's v0.14.0 → v0.14.2 bump changed only setup-node v7.1.0→v7.2.0 inside npm-release.yml and dependency-review-action v5.0.0→v5.0.1 inside deps-automerge.yml), the bump is pipeline-internal: publishing, automerge, ci_checks enforcement and npm trusted publishing (which names the caller's own publish.yml file, not ship's) all carry over unchanged, and rollback stays a revert of the two pin lines.
