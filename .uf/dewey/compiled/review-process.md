---
topic: review-process
tier: draft
compiled_at: 2026-12-29T14:58:13Z
compiled_by: dewey-distill-auto
synthesis_model: gpt-6.2-sol
sources:
  - review-process-20261025T185949-jay-flowers
  - review-process-20261025T213046-jay-flowers
  - review-process-20261026T014821-jay-flowers
  - dependency-management-20261025T185951-jay-flowers
  - rebranding-20261025T190004-jay-flowers
  - rename-hygiene-20261025T185936-jay-flowers
  - review-council-fix-loop-20261023T175223-jay-flowers
  - review-dispatch-20261025T185941-jay-flowers
  - review-dispatch-20261031T210521-jay-flowers
---

# review-process

## Verify artifacts, not checkboxes

When reviewing spec-driven changes with per-task `Verify:` clauses in `tasks.md`, spot-check the observable result of each checked item: rerun the grep, inspect the lockfile, or read the relevant configuration line. [review-process-20261025T185949-jay-flowers] A checked box records a process claim; it does not prove the current state of the artifact. [review-process-20261025T185949-jay-flowers]

In `opsx/rebrand-supervisor`, task 2.1 said `bun install` left the lockfile consistent, and task 3.2 said the old-name grep returned no matches, but `bun.lock` still contained the pre-rename package name. [review-process-20261025T185949-jay-flowers] The change still delivered both `FR-018` and `FR-019`, so the failed verification checks were distinct from whether the spec requirements were met. [review-process-20261025T185949-jay-flowers]

Compare the files the task list claims to modify with the actual changed-file list, and read each claimed-but-unchanged file before deciding whether work was missed or no edit was needed. [review-dispatch-20261025T185941-jay-flowers] In `opsx/rebrand-supervisor`, task 2.5 was checked and `proposal.md` listed `skills/reasoning-auditor/skill.md` as changed, but the file was untouched because it had no middleware or repository references to update. [review-dispatch-20261025T185941-jay-flowers] When a task is a genuine no-op, update the spec artifacts to say so rather than leaving them to imply that an edit was made. [review-dispatch-20261025T185941-jay-flowers]

## Check package identity and capability claims during a rename

Regenerate and commit the lockfile after changing the package name, then include lockfiles in the old-name grep and verify install consistency against the post-rename state. [dependency-management-20261025T185951-jay-flowers, rename-hygiene-20261025T185936-jay-flowers] The root package name is recorded in `bun.lock` under `workspaces[""].name` and in the name fields of `package-lock.json`, so editing `package.json` alone leaves the old identity in the lockfile. [dependency-management-20261025T185951-jay-flowers, rename-hygiene-20261025T185936-jay-flowers] In the `opencode-reasoning-audit` → `opencode-supervisor` rename, `package.json` line 2 had the new name while `bun.lock` line 6 retained the old one. [dependency-management-20261025T185951-jay-flowers] A stale lockfile can leave a fresh clone dirty after its first install and give frozen-lockfile workflows an inconsistent baseline. [dependency-management-20261025T185951-jay-flowers]

Add `package.json` to the rebrand checklist alongside README, AGENTS, and CHANGELOG, and verify every capability named in the package description or keywords against the shipped code. [rebranding-20261025T190004-jay-flowers] Carry over the README’s distinction between shipped and planned capabilities: the package metadata presented consoles for agent self-serve tools and engineer directives as shipped even though they were roadmap items. [rebranding-20261025T190004-jay-flowers]

## Review each fix as a mini-change

After a review-round fix changes behavior, search the documentation introduced by the change for descriptions of the old behavior, especially in limitations and configuration semantics, and recheck any counts the fix shifted before sending the change back for review. [review-process-20261025T213046-jay-flowers]

In `opsx/engineer-directives`, commit `d503bf8` replaced extension-allowlist path extraction with the broader `extractPolicyPaths` and added 13 regression tests. [review-process-20261025T213046-jay-flowers] README §9 still said `forbidPath` shared the verified-trace check’s extraction behavior and extension set, even though a new regression test contradicted that claim. [review-process-20261025T213046-jay-flowers] The CHANGELOG still reported 40 new tests and 137 total instead of 53 new tests and 150 total. [review-process-20261025T213046-jay-flowers] Both stale passages had been introduced by the change under review, so a sweep for affected documentation elsewhere would not have caught them. [review-process-20261025T213046-jay-flowers]

When a fix hardens a matching or extraction idiom, search the entire fix diff for the expression’s shape, not just the call site named in the finding, and check that sibling copies received the same hardening. [review-process-20261026T014821-jay-flowers] In `opsx/directive-gates`, the fix changed the trailing-slash basename fallback to `|| argPath.toLowerCase()` in `matchApproveGates` and `evaluateReviewGates`, but the anti-self-approval check added by the same commit still used `|| ''`. [review-process-20261026T014821-jay-flowers] Searching the diff for `split('/').pop()` would have surfaced all three copies on the same hook path. [review-process-20261026T014821-jay-flowers]

## Use successive review rounds to check subsystem interactions

After fixes land, use the next review round to examine interactions that earlier findings may have masked: event hooks and side sessions, fail-open paths and resource cleanup, or spec wording and detection heuristics. [review-council-fix-loop-20261023T175223-jay-flowers] In `opsx/audit-supervisor`, the first round reported 2 HIGH and 14 MEDIUM findings, including documentation issues that had not been filed and an unbounded abort on severe findings. [review-council-fix-loop-20261023T175223-jay-flowers] After those fixes, the second round found a new HIGH: auditor side sessions shared the plugin’s directory and re-entered the event hook, causing the plugin to audit its own auditor recursively. [review-council-fix-loop-20261023T175223-jay-flowers] The reviewer identified the recursion by tracing how the host dispatched events; the unit tests mocked the client, and the live smoke test exercised the auditor only through its fail-open path. [review-council-fix-loop-20261023T175223-jay-flowers] The third round approved the change with 9 LOW/MEDIUM advisories. [review-council-fix-loop-20261023T175223-jay-flowers]

## Dispatch the review council from the parent session

Keep review orchestration in the parent session and dispatch individual reviewers as parallel children rather than handing the entire workflow to a child driver. [review-dispatch-20261031T210521-jay-flowers] On `opsx/repair-trace-check-pipeline` in `opencode-supervisor` 2.6.0, two delegated `/uf.unleash` review attempts each exhausted their 30-minute window before the council finalized, leaving no dispatch artifact. [review-dispatch-20261031T210521-jay-flowers]

The successful parent run called `capture_review_diff` once, validated the plan with `plan_review_dispatch`, then used one `dispatch_review_runs` call to gather sibling evidence, build prompts, and launch parallel reviewers. [review-dispatch-20261031T210521-jay-flowers] It finished with `consolidate_dispatch`, recording the branch, head SHA, and `workflow_id` of `uf.review-council` as provenance. [review-dispatch-20261031T210521-jay-flowers] The parent run completed 5 reviewer runs in about 14 minutes and saved the approving artifact at `.uf/artifacts/dispatch/<correlation_id>.json`. [review-dispatch-20261031T210521-jay-flowers]
