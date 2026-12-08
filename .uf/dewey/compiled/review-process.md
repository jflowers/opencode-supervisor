---
topic: review-process
tier: draft
compiled_at: 2026-12-08T06:00:02Z
compiled_by: dewey-distill-auto
synthesis_model: gpt-6.2-sol
sources:
  - review-process-20261025T185949-jay-flowers
  - review-process-20261025T213046-jay-flowers
  - review-process-20261026T014821-jay-flowers
---

# review-process

## Verify artifacts, not checkboxes

When reviewing spec-driven changes with per-task `Verify:` clauses in `tasks.md`, spot-check the observable result of each checked item: rerun the grep, inspect the lockfile, or read the relevant configuration line. [review-process-20261025T185949-jay-flowers] A checked box records a process claim; it does not prove the current state of the artifact. [review-process-20261025T185949-jay-flowers]

In `opsx/rebrand-supervisor`, task 2.1 said `bun install` left the lockfile consistent, and task 3.2 said the old-name grep returned no matches, but `bun.lock` still contained the pre-rename package name. [review-process-20261025T185949-jay-flowers] The change still delivered both `FR-018` and `FR-019`, so the failed verification checks were distinct from whether the spec requirements were met. [review-process-20261025T185949-jay-flowers]

## Review each fix as a mini-change

After a review-round fix changes behavior, search the documentation introduced by the change for descriptions of the old behavior, especially in limitations and configuration semantics, and recheck any counts the fix shifted before sending the change back for review. [review-process-20261025T213046-jay-flowers]

In `opsx/engineer-directives`, commit `d503bf8` replaced extension-allowlist path extraction with the broader `extractPolicyPaths` and added 13 regression tests. [review-process-20261025T213046-jay-flowers] README §9 still said `forbidPath` shared the verified-trace check’s extraction behavior and extension set, even though a new regression test contradicted that claim. [review-process-20261025T213046-jay-flowers] The CHANGELOG still reported 40 new tests and 137 total instead of 53 new tests and 150 total. [review-process-20261025T213046-jay-flowers] Both stale passages had been introduced by the change under review, so a sweep for affected documentation elsewhere would not have caught them. [review-process-20261025T213046-jay-flowers]

When a fix hardens a matching or extraction idiom, search the entire fix diff for the expression’s shape, not just the call site named in the finding, and check that sibling copies received the same hardening. [review-process-20261026T014821-jay-flowers] In `opsx/directive-gates`, the fix changed the trailing-slash basename fallback to `|| argPath.toLowerCase()` in `matchApproveGates` and `evaluateReviewGates`, but the anti-self-approval check added by the same commit still used `|| ''`. [review-process-20261026T014821-jay-flowers] Searching the diff for `split('/').pop()` would have surfaced all three copies on the same hook path. [review-process-20261026T014821-jay-flowers]
