---
topic: content-pipeline
tier: draft
compiled_at: 2026-12-29T14:55:47Z
compiled_by: dewey-distill-auto
synthesis_model: gpt-6.2-sol
sources:
  - content-pipeline-20261025T213022-jay-flowers
  - content-pipeline-20261026T014817-jay-flowers
  - content-pipeline-20261030T221805-jay-flowers
  - content-pipeline-20261030T221817-jay-flowers
  - content-pipeline-20261030T221902-jay-flowers
  - content-pipeline-20261031T181817-jay-flowers
  - content-pipeline-20261031T210509-jay-flowers
  - content-pipeline-20261031T210511-jay-flowers
  - ci-cd-20261223T205940-jay-flowers
  - ci-cd-20261227T220752-jay-flowers
  - ci-cd-20261227T220753-jay-flowers
  - documentation-gate-20261025T200116-jay-flowers
  - github-actions-20261216T205626-jay-flowers
  - release-pipeline-20261223T210055-jay-flowers
  - release-pipeline-20261227T220754-jay-flowers
  - uf-unleash-20261031T210523-jay-flowers
---

# content-pipeline

## Verify the release gates in both repositories

In `jflowers/opencode-supervisor`, the documentation-gate label is `documentation`, not `docs`; an empty result from `gh issue list --label docs --state open` can hide a correctly labeled issue and lead to a false finding or a duplicate [content-pipeline-20261026T014817-jay-flowers]. List the repository’s open issues or labels before treating an empty label-filtered result as proof that an issue is missing [content-pipeline-20261026T014817-jay-flowers].

A `tasks.md` follow-up that names in-repo docs, blog, and tutorial issues does not satisfy the separate website gate [content-pipeline-20261030T221902-jay-flowers]. Releases 2.0–2.4 had paired “Update opencode-supervisor capabilities” issues in `unbound-force/website` (#326–#331), but the 2.5.0 change listed only in-repo issues #30, #31, and #4 until review caught the missing website issue [content-pipeline-20261030T221902-jay-flowers]. Run `gh issue list --repo unbound-force/website --state all --search "<project>"` and confirm that the issue series includes the current release [content-pipeline-20261030T221902-jay-flowers].

Treat the checkbox as bookkeeping, not evidence in either direction: search the current repository and `unbound-force/website` for the change name before flagging a missing gate or accepting it as complete [documentation-gate-20261025T200116-jay-flowers]. For `opsx/agent-reminders` (2.1.0), task 5.1 was still unchecked at review time even though in-repo #11 and `unbound-force/website#327` had both been filed just before the council dispatch; the inverse also occurred, when a checked box named only one target and the website gate had not been executed [documentation-gate-20261025T200116-jay-flowers]. Record the filed issue numbers in the checkbox text or workflow follow-up in `tasks.md` so the evidence survives archiving [documentation-gate-20261025T200116-jay-flowers].

## Check the per-minor-release blog cadence

The project tracks a blog post for each minor release: 2.0 → #7, 2.1.0 → #12, 2.2.0 → #16, 2.3.0 → #21, and 2.4.0 → #25 [content-pipeline-20261030T221805-jay-flowers]. Search for the release version in the blog issue title, such as `blog: ... 2.5.0`, rather than relying on topic keywords alone [content-pipeline-20261030T221805-jay-flowers]. New capability specs meet the bar for a blog post even when the release reads primarily as a fix, as with 2.5.0’s supervisor-logging and auditor-config specs [content-pipeline-20261030T221805-jay-flowers].

The blog issue has no task-level owner: the task-6.3 pattern gates only the in-repo docs issue and the website capabilities issue [content-pipeline-20261031T210511-jay-flowers]. A final release task with exactly those two targets is a signal to check for the blog issue separately during curator review [content-pipeline-20261031T210511-jay-flowers]. The review council filed #31 for 2.5.0; once the blog issue is filed, add its number alongside the docs and website issues in the release follow-up so `/uf.finale` threads all three [content-pipeline-20261031T210511-jay-flowers].

## Check tutorial scope and standalone skill parity

An umbrella tutorial issue can retain its label while missing workflows introduced after its original scope was written [content-pipeline-20261025T213022-jay-flowers]. Adoption-tutorial issue #4 was scoped at 1.0 around the old session-config key and a two-file test command, and it was never extended to cover 2.2.0’s directive-authoring workflow [content-pipeline-20261025T213022-jay-flowers]. Match the new workflow’s steps against the issue’s scope bullets, and extend the umbrella issue in the same change that introduces the adoption workflow [content-pipeline-20261025T213022-jay-flowers].

When a change modifies the shared audit technique—such as survival rules in `src/stripper.ts` or invariant semantics in `src/auditor.ts`—the proposal’s Docs or Out-of-scope bullets must explicitly say whether `skills/reasoning-auditor/skill.md` is affected [content-pipeline-20261031T181817-jay-flowers]. Search the proposal for `skill` and flag a missing disposition; a list limited to README, CHANGELOG, and AGENTS.md does not assess the second distribution artifact [content-pipeline-20261031T181817-jay-flowers]. The 2.5.0 CHANGELOG set the precedent by recording that the standalone skill tracked the middleware when the technique changed, moving from 1.0.0 to 1.1.0 [content-pipeline-20261031T181817-jay-flowers]. When the skill is unaffected, a one-line explanation is enough—for example, trace-semantics changes do not map to a skill with no trace ledger or tool guard [content-pipeline-20261031T181817-jay-flowers].

## Recheck content after review changes behavior

A docs gate verified in an earlier review round must be checked again if a later round changes user-facing behavior [content-pipeline-20261030T221817-jay-flowers]. In `opsx/fix-supervisor-logging`, the first round filed docs issue #30 and blog issue #31 against commit `0daeb46` and wrote the 2.5.0 CHANGELOG migration notes [content-pipeline-20261030T221817-jay-flowers]. The next round widened FR-061 protected-state blocking to the directives directory, but the migration notes, #30’s impact list, and #31’s blog angles were not updated; #31’s FR-range and README-section citations had also been wrong from the start [content-pipeline-20261030T221817-jay-flowers]. Compare the later round’s behavioral changes against every earlier tracking issue and release-doc entry, and bring them back into sync in the same round [content-pipeline-20261030T221817-jay-flowers].

## Report missing issues from restricted review sessions

A dispatched Divisor review child cannot create issues in GitHub, Jira, or any other tracker under its response contract [content-pipeline-20261031T210509-jay-flowers]. Verify what exists with `gh issue list` and `gh issue view`; if an issue is missing, include the exact `gh issue create` command—with title, labels, and full body—in the finding’s recommendation for the developer to run before merge [content-pipeline-20261031T210509-jay-flowers]. This was the required approach for the missing 2.6.0 blog issue during the `opsx/repair-trace-check-pipeline` review-council dispatch [content-pipeline-20261031T210509-jay-flowers].

## Verify the working tree before and after review dispatch

Re-run `git status --short` when resuming a review pipeline and again after the dispatch returns; a handoff saying the tree is clean does not establish that it stayed clean [uf-unleash-20261031T210523-jay-flowers]. On `opsx/repair-trace-check-pipeline`, the handoff reported a clean tree at `3b9c875`, but during the 14-minute dispatch a parallel session created `src/arg-repair.ts`, edited `index.ts`, `src/config-file.ts`, and `src/directives.ts`, and bumped `PLUGIN_VERSION` ahead of `package.json` [uf-unleash-20261031T210523-jay-flowers]. Look for untracked files outside the feature directory, modification times newer than the handoff, and version constants out of lockstep [uf-unleash-20261031T210523-jay-flowers]. A base-mode `capture_review_diff` covers only committed state, so approval still applies to the reviewed commit, but a later `git add .`—as used by `/uf.finale`’s `uf_finale_stage`—can stage unrelated, unreviewed work, and the dirty tree can fail the version lockstep test [uf-unleash-20261031T210523-jay-flowers].

## Keep reusable-workflow pins in sync

GitHub Actions reusable-workflow `with:` inputs cannot reference the caller’s `env` context, so keep shared pins in workflow-level `env`, repeat them as literals in the reusable call, and add a sibling-job grep check that fails CI if the copies drift [ci-cd-20261227T220752-jay-flowers].

In opencode-supervisor’s `.github/workflows/ci.yml`, update all three Gaze pins together: the local `gaze` job’s `GAZE_VERSION`, the `gaze-ai-report` job’s `uses:` SHA and version comment, and its `gaze-version` input [ci-cd-20261223T205940-jay-flowers, github-actions-20261216T205626-jay-flowers]. Dependabot updates only the `uses:` SHA, so complete the companion pin updates and verify the version comment in the same PR [ci-cd-20261223T205940-jay-flowers, github-actions-20261216T205626-jay-flowers]. The fail-closed “Check the pins agree” step greps the version comment and `gaze-version` input against `GAZE_VERSION`; if it fails, fix the pins rather than changing the comment back to the old version or weakening the check [ci-cd-20261223T205940-jay-flowers].

Also check the local Go pin against the new Gaze release: the local job builds from source using `go install ...@${GAZE_VERSION}` with `go-version: "1.25"`, while the v2.9.0 reusable workflow defaults to Go 1.27 [github-actions-20261216T205626-jay-flowers]. Check separately whether reading-stone needs an update, because its two pins can agree with each other without moving and therefore pass the pin-agreement check [github-actions-20261216T205626-jay-flowers].

## Preserve diagnostics when a required check fails

A quality gate inside a required CI job can prevent downstream report jobs with `needs:` on that job from running when the gate fails, and diagnostics left in `$RUNNER_TEMP` disappear with the runner [ci-cd-20261227T220753-jay-flowers]. Print the diagnostic log or upload it from the failing job with an `if: failure()` artifact step so contributors can see which function failed without reproducing the toolchain locally [ci-cd-20261227T220753-jay-flowers].

## Review release-workflow bumps as behavior changes

For repositories using pinned reusable workflows from `jflowers/ship`, review a Dependabot ship-group bump as a change to the local release path, not just a version update [release-pipeline-20261223T210055-jay-flowers]. Move the `npm-release.yml` pin in `publish.yml` and the `deps-automerge.yml` pin in `dependabot-automerge.yml` together in one PR so publishing and automerge use the same ship version; if the bump needs to be rolled back, revert both pin lines [release-pipeline-20261223T210055-jay-flowers].

With ship v0.14.0 (`b75cdbd500b23b273160103997dee113492e6a96`), a publish dispatch immediately after a merge to main is refused while the new commit’s checks are still running; a HEAD whose checks never ran is also refused [release-pipeline-20261223T210055-jay-flowers]. Re-dispatch after the merge’s checks turn green; a version already published to npm is skipped [release-pipeline-20261223T210055-jay-flowers].

A quality gate inside a required CI job is enforced transitively at release time when the job is named in the caller’s `ci_checks`, such as `["check"]`; the gate does not need a separate entry in the publish workflow’s `checks:` list [release-pipeline-20261227T220754-jay-flowers].

## Open Conflicts

- The ship v0.14.0 upgrade note says the workflow can release the newest green commit rather than only HEAD, while still refusing a HEAD whose checks are running or never ran [release-pipeline-20261223T210055-jay-flowers].
- The npm-release preflight note says the caller’s `ci_checks` are enforced on HEAD before any tag is created, which would prevent releasing an older green commit when HEAD fails those checks [release-pipeline-20261227T220754-jay-flowers].
