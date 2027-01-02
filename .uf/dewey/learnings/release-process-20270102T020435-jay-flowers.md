---
tag: release-process
author: jay-flowers
category: gotcha
created_at: 2027-01-02T02:04:35Z
identity: release-process-20270102T020435-jay-flowers
tier: draft
as_of: "opencode-supervisor@97339af2a74257477c2cfadfd3e55bbdd617bf18"
---

In opencode-supervisor's release flow, a fix PR for a just-shipped version must file its CHANGELOG entry under `## [Unreleased]`, never under the released version's own section. The post-release docs PR moves only Unreleased entries under the new tag (e.g. 2.17.1), so an entry filed under the buggy released section (2.17.0) is stranded there permanently and misattributes the fix to the version that carries the bug. The trap is sibling-section gravity: the fix's FR-124..FR-132 sibling entries live under [2.17.0], but the fix itself ships in the next tag. Found reviewing fix-false-v2-errors-in-v1-terminal-app, where task 5.2 explicitly said "Unreleased" and the entry still landed under [2.17.0]. Cross-check every CHANGELOG placement against the task text and the proposal's rollout version before marking the docs task complete.
