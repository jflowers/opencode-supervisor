---
tag: release-pipeline
author: jay-flowers
category: gotcha
created_at: 2026-12-31T22:15:20Z
identity: release-pipeline-20261231T221520-jay-flowers
tier: draft
as_of: "opencode-supervisor@4f1ffb717250b28858bd9bade48c65311a5527fa"
---

jflowers/ship's shared npm-release pipeline re-runs a repo's publish-time checks under a single node_version input (opencode-supervisor's publish.yml pins 24), so a Node version-floor CI leg added to ci.yml is never re-executed at the floor during publish. The floor still gates releases only because the preflight requires the repo's aggregated `check` conclusion on HEAD (ci_checks: '["check"]') — wire any new floor leg into the aggregated required check, as opencode-supervisor's test-node job is (needs: [test, test-node, gaze-gate]), or releases stop inheriting it.
