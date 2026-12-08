---
topic: openspec
tier: draft
compiled_at: 2026-12-08T05:59:46Z
compiled_by: dewey-distill-auto
synthesis_model: gpt-6.2-sol
sources:
  - openspec-20261023T164933-jay-flowers
  - openspec-20261026T014819-jay-flowers
  - openspec-20261030T221843-jay-flowers
  - openspec-20261030T221849-jay-flowers
  - openspec-20261030T222001-jay-flowers
---

# openspec

## Allocate and verify requirement IDs

Treat FR-NNN IDs as unique across the repository’s entire spec history: before numbering a new change, find the highest allocated ID in released CHANGELOG entries and active, unarchived changes under `openspec/changes/`, not just in the archive. [openspec-20261030T221843-jay-flowers] While `directive-gates` still held FR-043 through FR-048 in an unarchived change, `fix-supervisor-logging` allocated FR-043 through FR-051, leaving `index.ts` comments and the CHANGELOG with conflicting meanings for six IDs. [openspec-20261030T221843-jay-flowers]

Before dispatching the review council, grep for `^### Requirement:` under `openspec/changes/` and compare the IDs in the delta headers with the IDs cited in the design, tasks, CHANGELOG, and code comments. [openspec-20261026T014819-jay-flowers] In `directive-gates`, the delta headers omitted the FR-043 through FR-048 labels cited elsewhere, so after the delta synced to `openspec/specs/`, those citations in the CHANGELOG and code JSDoc no longer resolved by search. [openspec-20261026T014819-jay-flowers]

## Keep artifacts in sync as evidence and scope change

When a spike invalidates a command, API, or config field, search every spec artifact for the exact invalidated string and fix or annotate every hit before marking the spike task done. [openspec-20261023T164933-jay-flowers] In `opsx/audit-supervisor`, spike 1.4 showed that `bunx oh-my-opencode install --local .` did not exist, but completed task 4.3 in `tasks.md` and the Migration Plan in `design.md` still instructed readers to run it. [openspec-20261023T164933-jay-flowers]

When review adds a requirement to an existing delta, compare the delta’s actual FR set with every artifact that names an FR range, update the range descriptions in `tasks.md`, add a task for the new work, and extend the proposal’s Impact list to cover newly touched files. [openspec-20261030T222001-jay-flowers] Adding FR-061 to a delta still described as FR-056 through FR-060 left stale task descriptions, no matching task entry, and an incomplete Impact list even though the implementation, tests, and user-facing docs shipped correctly. [openspec-20261030T222001-jay-flowers]

## Put shipped security behavior in the spec delta

Record security hardening added during review as a numbered requirement in the spec delta, not just in design risk notes or CHANGELOG migration notes: only the delta syncs into the canonical capability specs at archive time. [openspec-20261030T221849-jay-flowers] In `fix-supervisor-logging`, agent-write protection for the new supervisor config files was implemented, tested, and documented, but the delta contained no requirement for it and the proposal still declared “Modified Capabilities: None,” leaving the active restriction out of the archived spec. [openspec-20261030T221849-jay-flowers]
