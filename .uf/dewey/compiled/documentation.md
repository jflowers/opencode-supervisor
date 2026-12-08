---
topic: documentation
tier: draft
compiled_at: 2026-12-08T05:58:20Z
compiled_by: dewey-distill-auto
synthesis_model: gpt-6.2-sol
sources:
  - documentation-20261022T210659-jay-flowers
  - documentation-20261022T210700-jay-flowers
  - documentation-20261023T164930-jay-flowers
  - documentation-20261023T164939-jay-flowers
  - documentation-20261023T175123-jay-flowers
  - documentation-20261023T175131-jay-flowers
  - documentation-20261025T185939-jay-flowers
  - documentation-20261025T190001-jay-flowers
  - documentation-20261025T190003-jay-flowers
  - documentation-20261025T200119-jay-flowers
  - documentation-20261025T213021-jay-flowers
  - documentation-20261025T213048-jay-flowers
  - documentation-20261026T000533-jay-flowers
  - documentation-20261026T000539-jay-flowers
  - documentation-20261030T221731-jay-flowers
  - documentation-20261030T221804-jay-flowers
  - documentation-20261030T221846-jay-flowers
  - documentation-20261030T221904-jay-flowers
  - documentation-20261030T221956-jay-flowers
  - documentation-20261030T221958-jay-flowers
  - documentation-20261030T222000-jay-flowers
---

# documentation

## Scope documentation by behavior, not by file

When scoping a spec, compare the proposed behavior with the overview and architecture in `AGENTS.md` and the README, and search those documents for every API the change removes; a task that only adds a structure entry can leave deleted APIs described as current [documentation-20261022T210659-jay-flowers]. When an existing subsystem gains a responsibility, such as a new reason for the tool guard to block an action, update its Architecture bullet as well as any module or structure entries [documentation-20261030T221956-jay-flowers].

For new capabilities, search the Markdown files for the affected concepts and name the affected passages in the docs task: roadmap entries may need to become shipped capabilities, state inventories may need another item, and comparisons between the core and optional distributions may need a new differentiator [documentation-20261025T200119-jay-flowers]. For a widened default, search for the old scope’s signature phrase and update every inventory and any advice that depended on the old boundary; when tool-guard protection expanded beyond `approvals.json`, the Engineer Console and Limitations sections needed changes as well as Configuration [documentation-20261030T221904-jay-flowers].

## Keep repeated references in sync

Treat a configuration precedence chain as a repeated claim: search for its tier names and distinctive old wording across the README, `AGENTS.md`, contributor docs, and skills, including multiple restatements within one file [documentation-20261023T175131-jay-flowers, documentation-20261030T221846-jay-flowers]. Document which tiers are actually reachable from the relevant runtime path; a README caveat about the session tier being unreachable from hooks does not fix an Architecture or Coding Conventions bullet that still presents it as live [documentation-20261023T175131-jay-flowers].

When knobs are added or their semantics change, update the canonical configuration table, export examples, and feature prose; check whether existing rows still distinguish a cap on stored state from a cap on rendered output [documentation-20261026T000533-jay-flowers, documentation-20261026T000539-jay-flowers]. When a composed artifact gains a section, check every inventory of its contents, including introductions, module descriptions, and structure-tree comments, rather than relying on the feature section alone [documentation-20261026T000533-jay-flowers]. Put canonical registers on the verification issue’s checklist so that post-merge verification does not simply repeat a feature-section-only review [documentation-20261026T000533-jay-flowers].

Treat copy-pasteable commands as duplicated state: when a test file changes an explicit `node --test` list, search for the other copies in `package.json`, `AGENTS.md`, and the README [documentation-20261025T213021-jay-flowers]. When source modules and companion tests land together, compare the added files against both the source and test trees in `AGENTS.md` and update those trees and the test command in one pass [documentation-20261030T221804-jay-flowers].

## Reconcile documentation with verification

If documentation is written before live verification, schedule an explicit follow-up or reopen the docs task: compare the recorded smoke-test or spike findings with user-facing benefits and limitations before marking the change complete [documentation-20261023T164930-jay-flowers, documentation-20261023T164939-jay-flowers]. In the audit-supervisor change, the tested gateways dropped the secondary system messages carrying the memo, and severe aborts could loop without bound on markers re-quoted from history; the earlier README pass did not reflect either finding [documentation-20261023T164930-jay-flowers, documentation-20261023T164939-jay-flowers].

When a tool distinguishes an invariants-only pass, an LLM-reviewed pass, and a failed-open result, update every section that describes the tool or the affected pipeline stage, not just Configuration and Limitations [documentation-20261030T221731-jay-flowers]. Treat factual claims in the CHANGELOG and README as part of every review-fix loop, and verify test counts against the final artifact or runner summary; in the engineer-directives release, the changelog retained “40 new tests (137 total)” after review fixes brought the shipped counts to 53 new and 150 total [documentation-20261025T213048-jay-flowers].

## Make documentation gates and issue follow-ups explicit

In the supervisor project, the `AGENTS.md` gate requires a documentation issue in the current repository before PR merge, while the organization’s Cross-Repo Documentation rule requires a separate issue in `unbound-force/website` for user-facing changes [documentation-20261022T210700-jay-flowers, documentation-20261025T185939-jay-flowers]. Name both destination repositories in the workflow task when both gates apply, and have reviewers search the website repository’s open issues for the change before accepting the gate as satisfied [documentation-20261025T185939-jay-flowers].

Link blog and tutorial opportunities in the change’s `tasks.md` workflow follow-up when they are filed, alongside the mandatory documentation issues, so the links survive archival of the change directory [documentation-20261023T175123-jay-flowers]. For a rename, search open issues labeled tutorial, blog, or docs as well as repository files: retitle or comment on issues that still prescribe the old identity or configuration, and link them from the same follow-up [documentation-20261025T190001-jay-flowers]. The supervisor rename passed its file-scoped stale-reference check while an open tutorial still prescribed old configuration names that the renamed release silently ignored [documentation-20261025T190001-jay-flowers].

## Check release summaries, metadata, and distributions

Keep roadmap qualifiers intact in short metadata, including package descriptions, keywords, and manifest summaries; a README that labels consoles as planned does not correct a package description that presents them as shipped [documentation-20261025T190003-jay-flowers]. When promoting unreleased notes into a versioned release, compare each changed behavior’s key terms with the README lede and summary bullets, even if the feature body is already correct; the memo-delivery body described a trailing user message while the summary still said the memo rode the system prompt [documentation-20261030T222000-jay-flowers].

When a fix ships in multiple distributions, check that release notes name each affected artifact and add a per-distribution note or upgrade instruction where needed [documentation-20261030T221958-jay-flowers]. A standalone skill installed by copying one file needs a visible re-copy instruction when appropriate; a version bump inside that file does not notify users who already copied it [documentation-20261030T221958-jay-flowers].
