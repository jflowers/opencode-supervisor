---
topic: changelog-accuracy
tier: draft
compiled_at: 2026-12-29T14:55:26Z
compiled_by: dewey-distill-auto
synthesis_model: gpt-6.2-sol
sources:
  - changelog-accuracy-20261025T213044-jay-flowers
  - changelog-accuracy-20261026T000538-jay-flowers
  - changelog-accuracy-20261031T210506-jay-flowers
  - changelog-accuracy-20261031T210513-jay-flowers
  - config-migration-20261025T190007-jay-flowers
---

# changelog-accuracy

## Verify both counts against the final diff

Treat “new tests” and “total tests” as separate claims: count added `test()` declarations in the final diff and check for removals to verify the delta, then count declarations in the final test files or run the suites to verify the total. [changelog-accuracy-20261025T213044-jay-flowers, changelog-accuracy-20261026T000538-jay-flowers, changelog-accuracy-20261031T210506-jay-flowers]

Recheck the counts just before opening the PR and again if review adds tests, or defer writing the counts until review settles. [changelog-accuracy-20261025T213044-jay-flowers, changelog-accuracy-20261031T210513-jay-flowers]

In opencode-supervisor 2.2.0 (`opsx/engineer-directives`), the CHANGELOG shipped “40 new tests (137 total),” but the final `test/directives.test.ts` defined 53 tests, bringing the actual total to 150. [changelog-accuracy-20261025T213044-jay-flowers] The first review-round fix added 13 regression tests after the entry was written, and neither the fix commit nor the docs task rechecked the counts. [changelog-accuracy-20261025T213044-jay-flowers]

In opencode-supervisor 2.6.0 (`repair-trace-check-pipeline`), the CHANGELOG shipped “9 new tests (303 total),” but the final diff added 27 test declarations—26 in `test/audit.test.ts` and one in `test/gates.test.ts`—with none removed. [changelog-accuracy-20261031T210506-jay-flowers, changelog-accuracy-20261031T210513-jay-flowers] The total of 303 was correct because it was rechecked against the runner; the delta was not rechecked. [changelog-accuracy-20261031T210506-jay-flowers]

## Check the previous release before flagging a mismatch

When a new total does not match the previous CHANGELOG total plus the stated additions, count declarations per file before deciding which entry is wrong. [changelog-accuracy-20261026T000538-jay-flowers]

The opencode-supervisor 2.3.0 entry’s “32 new tests (182 total)” looked wrong against the 2.2.0 entry’s “137 total,” because 137 + 32 = 169. [changelog-accuracy-20261026T000538-jay-flowers] The actual 2.3.0 count was 182: 67 audit, 8 memo, 22 reminders, 53 directives, and 32 console tests. [changelog-accuracy-20261026T000538-jay-flowers] The error was in the older entry: 2.2.0 had 150 tests, not 137. [changelog-accuracy-20261026T000538-jay-flowers]

## Make verification part of the release task

Put a **Verify** line on the version-stamp task that derives the delta from added `test()` lines across changed test files instead of repeating the number already written in the CHANGELOG. [changelog-accuracy-20261031T210513-jay-flowers] Treat the task as incomplete whenever a review iteration adds tests, and have reviewers mechanically verify both the delta and the total before signing off. [changelog-accuracy-20261031T210506-jay-flowers, changelog-accuracy-20261031T210513-jay-flowers] Written reminders alone did not prevent the stale count from recurring. [changelog-accuracy-20261031T210506-jay-flowers, changelog-accuracy-20261031T210513-jay-flowers]

## List every breaking configuration rename

For a clean-break configuration rename, ship four mitigations together: a semver MAJOR bump, a README migration table mapping every old name to its new name and listing any removed variables, a BREAKING entry in the CHANGELOG listing each rename individually, and a startup log that reports the effective configuration—not just the defaults—so operators can spot silent fallback once legacy names are no longer read. [config-migration-20261025T190007-jay-flowers] Use a grep gate to verify that no live references to the old names remain outside historical artifacts, and track future detection and warning for legacy names in an issue. [config-migration-20261025T190007-jay-flowers]

In opencode-supervisor 2.0.0, the `OPENCODE_AUDITOR_*` → `OPENCODE_SUPERVISOR_*` migration silently ignored legacy names by design, but the startup identity log reported the effective auditor model and variant at load time, giving operators a way to spot fallback without an alias layer. [config-migration-20261025T190007-jay-flowers]

## Open Conflicts

- One account describes the opencode-supervisor 2.6.0 mismatch as the third occurrence of this failure mode, despite two prior learnings. [changelog-accuracy-20261031T210506-jay-flowers]
- Another account describes the same mismatch as the fourth occurrence, despite three prior learnings. [changelog-accuracy-20261031T210513-jay-flowers]
