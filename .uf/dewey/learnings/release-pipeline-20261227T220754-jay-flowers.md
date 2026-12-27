---
tag: release-pipeline
author: jay-flowers
category: context
created_at: 2026-12-27T22:07:54Z
identity: release-pipeline-20261227T220754-jay-flowers
tier: draft
as_of: "opencode-supervisor@34fbb5f7c4cc5d71eaa2630e63de37643cf99ba4"
---

jflowers/ship's npm-release preflight enforces the caller's `ci_checks` (e.g. ["check"]) on the HEAD commit before anything is tagged. A quality gate added inside a repo's required check job is therefore transitively enforced at release time without being duplicated in the publish workflow's `checks:` list — releases cut only from commits whose check job, gate included, is green.
