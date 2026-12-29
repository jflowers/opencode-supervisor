---
topic: openspec
tier: draft
compiled_at: 2026-12-29T14:57:46Z
compiled_by: dewey-distill-auto
synthesis_model: gpt-6.2-sol
sources:
  - openspec-20261023T164933-jay-flowers
  - openspec-20261026T014819-jay-flowers
  - openspec-20261030T221843-jay-flowers
  - openspec-20261030T221849-jay-flowers
  - openspec-20261030T222001-jay-flowers
  - openspec-workflow-20261026T000536-jay-flowers
  - spec-artifact-hygiene-20261023T164929-jay-flowers
  - spec-consistency-20261031T181820-jay-flowers
  - spec-management-20261030T221848-jay-flowers
  - spec-review-20261031T181815-jay-flowers
  - spec-workflow-20261026T014816-jay-flowers
  - spike-driven-plugin-development-20261023T175227-jay-flowers
---

# openspec

## Allocate and verify requirement IDs

Treat FR-NNN IDs as unique across the repository’s entire spec history: before numbering a new change, find the highest allocated ID in released CHANGELOG entries and active, unarchived changes under `openspec/changes/`, not just in the archive. [openspec-20261030T221843-jay-flowers] While `directive-gates` still held FR-043 through FR-048 in an unarchived change, `fix-supervisor-logging` allocated FR-043 through FR-051, leaving `index.ts` comments and the CHANGELOG with conflicting meanings for six IDs. [openspec-20261030T221843-jay-flowers]

Search the whole repository for de facto claims in code comments, design docs, and CHANGELOG entries, even when those IDs do not appear in formal requirement headers. [spec-management-20261030T221848-jay-flowers] In `directive-gates`, code comments and `design.md` claimed FR-043 through FR-048 while the delta headers remained unnumbered, so allocating from the last archived header, FR-042, reused six IDs. [spec-management-20261030T221848-jay-flowers]

Before dispatching the review council, grep for `^### Requirement:` under `openspec/changes/` and compare the IDs in the delta headers with the IDs cited in the design, tasks, CHANGELOG, and code comments. [openspec-20261026T014819-jay-flowers] In `directive-gates`, the delta headers omitted the FR-043 through FR-048 labels cited elsewhere, so after the delta synced to `openspec/specs/`, those citations in the CHANGELOG and code JSDoc no longer resolved by search. [openspec-20261026T014819-jay-flowers]

## Keep artifacts in sync as evidence and scope change

When a spike invalidates a command, API, or config field, search every spec artifact for the exact invalidated string and fix or annotate every hit before marking the spike task done. [openspec-20261023T164933-jay-flowers] In `opsx/audit-supervisor`, spike 1.4 showed that `bunx oh-my-opencode install --local .` did not exist, but completed task 4.3 in `tasks.md` and the Migration Plan in `design.md` still instructed readers to run it. [openspec-20261023T164933-jay-flowers]

Include the README and any other document written before the spike that relied on the disproven assumption, so the deployment record agrees with the evidence. [spec-artifact-hygiene-20261023T164929-jay-flowers]

When review adds a requirement to an existing delta, compare the delta’s actual FR set with every artifact that names an FR range, update the range descriptions in `tasks.md`, add a task for the new work, and extend the proposal’s Impact list to cover newly touched files. [openspec-20261030T222001-jay-flowers] Adding FR-061 to a delta still described as FR-056 through FR-060 left stale task descriptions, no matching task entry, and an incomplete Impact list even though the implementation, tests, and user-facing docs shipped correctly. [openspec-20261030T222001-jay-flowers]

When review changes implemented behavior, such as returning all matches instead of one or changing log fields, update `design.md` and `tasks.md` in the same fix commit rather than updating only the README and CHANGELOG. [spec-workflow-20261026T014816-jay-flowers] If a review fix changes a cross-reference list, update every copy in the same edit, including the proposal’s Modified Capabilities, the delta’s Purpose, and the design decisions. [spec-review-20261031T181815-jay-flowers] In `repair-trace-check-pipeline`, the F1 fix added FR-001 to the proposal’s reasoning-audit list and design D2/D10, but the trace-check delta’s Purpose still listed only FR-002, FR-003, and FR-006. [spec-review-20261031T181815-jay-flowers]

## Verify host behavior before implementation

When a fast-moving host runtime’s typings lag its behavior, verify the public API against the shipped binary or source before implementing, and record dated findings in the design so reviewers can cite them and amend them as evidence changes. [spike-driven-plugin-development-20261023T175227-jay-flowers] In `opsx/audit-supervisor`, four Phase 1 spikes against the installed OpenCode 1.19.0 binary’s embedded source became D6 subsections in `design.md` and guided Phase 3 hook wiring and both review fix loops. [spike-driven-plugin-development-20261023T175227-jay-flowers] The spikes established that `message.part.updated` uses `part.time.end` for completion and `sessionID:messageID:partID` for deduplication, that steer delivery uses V1 `promptAsync` plus abort with no delivery option, and that a throw inside `tool.execute.before` propagates verbatim. [spike-driven-plugin-development-20261023T175227-jay-flowers] They also established that file-source plugins require a default-exported `PluginModule` with an `id`. [spike-driven-plugin-development-20261023T175227-jay-flowers]

## Declare every affected capability

In this repository, adding a requirement to another capability’s surface means declaring that capability under Modified Capabilities, even when `openspec/specs/` contains no main specs: the per-change capability graph is how reviewers and future changes find prior requirements. [openspec-workflow-20261026T000536-jay-flowers] Both `agent-reminders` and `engineer-directives` declared `supervisor-memo` modified for their memo sections, but `supervisor-tools` declared “Modified Capabilities: None” despite adding FR-036 for a memo section, making `MemoLimits` required, and changing retention in a way that rewrote two FR-017-era storage-bound tests. [openspec-workflow-20261026T000536-jay-flowers] Before marking the artifacts done, reconcile the proposal’s Capabilities, Impact, and Compatibility bullets with the final CHANGELOG “Changed” entries and rewritten tests, especially if the proposal claims observable behavior and existing suites are unchanged. [openspec-workflow-20261026T000536-jay-flowers]

When a change alters what belongs in shared state, grep the entire spec tree for the structure’s name and identify every consumer whose contract relies on the old invariant, not just the consumer that motivated the change. [spec-consistency-20261031T181820-jay-flowers] For each affected consumer, add a Modified Capabilities entry and a D10 archive-time reconciliation note, or add an explicit task to decide how to preserve the old semantics at that consumer. [spec-consistency-20261031T181820-jay-flowers] In `repair-trace-check-pipeline`, FR-063 expanded the verified trace from passed steps only to passed or minor-failed steps, so the `directive-gates` membership check could release a guardrail on a minor-failed step despite requiring a passed one, and `supervisor-tools` FR-037 still described appending a passed focus. [spec-consistency-20261031T181820-jay-flowers] Watch for a design that names only one consumer, a Non-Goal that promises unchanged sibling semantics even though the shared input changes, or a requirement citation that resolves nowhere in the tree. [spec-consistency-20261031T181820-jay-flowers]

## Put shipped security behavior in the spec delta

Record security hardening added during review as a numbered requirement in the spec delta, not just in design risk notes or CHANGELOG migration notes: only the delta syncs into the canonical capability specs at archive time. [openspec-20261030T221849-jay-flowers] In `fix-supervisor-logging`, agent-write protection for the new supervisor config files was implemented, tested, and documented, but the delta contained no requirement for it and the proposal still declared “Modified Capabilities: None,” leaving the active restriction out of the archived spec. [openspec-20261030T221849-jay-flowers]
