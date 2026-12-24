# Proposal

## Why

Two guards can be passed without the engineer's say.

**The guard lock is too narrow.** `lockGuards: true` promises that a
repository's own files and environment cannot turn the guards off
(FR-075). It strips the on/off values, but three other settings reach
the same result from the project file, the plugin options, or the
environment:

- `maxTimeoutFailOpens` and `maxCoveredTimeoutFailOpens` cap how often
  the trace check lets a call through after a timed-out wait. At
  1,000,000 the cap is gone.
- `stripMode: "strict"` drops prose that names a file. The verified
  trace stays empty, and the trace check never blocks on an empty
  trace (FR-011).
- `auditorModel` can replace the model the engineer chose with one that
  does not exist. Every peer audit then fails open.

**Review gates open without a review.** The README calls a passed peer
audit the sign-off. The trace also marks a step `passed` when the
auditor errors (FR-005), when no auditor model is set (FR-060), and
when a finding is dropped for citing a rule that does not exist
(FR-113). The gate cannot tell these from a real verdict and opens. An
auditor outage therefore removes the gate.

## What Changes

- FR-120 (new): under the lock, tiers above the global file cannot raise
  the two fail-open caps or select `strict`.
- FR-121 (new): under the lock, they cannot replace an auditor model or
  variant that the global file pins. Ignored values warn.
- FR-122 (new): a review gate opens only on a step the auditor model
  itself passed. The trace records which entries those are.
- FR-123 (new): the block reason and `request_audit` say when an audit
  did not count.
- The review gate requirement in `directive-gates` is reworded to match.

A review gate with no auditor model now always blocks. The block reason
says so and points at `auditorModel`. **This is a behavior change** for
anyone who has `review` rules but no auditor model.

Considered and not done:

- Failing the trace check closed when an audit fails. It would stop
  every session during an auditor outage (FR-005). Review gates are
  rules an engineer chose to add, like approve gates.
- Ignoring a project's `auditorModel` whenever the lock is on. Teams
  share that setting. An engineer who wants it fixed sets it in the
  global file.
- Locking `maxRegenerations`, `maxOnDemandAudits`, and `memoLimits`.
  They bound advice to the agent, not what the guard blocks.

## Capabilities

### Modified Capabilities

- `supervisor-config`: FR-120, FR-121.
- `directive-gates`: FR-122, FR-123, and the review gate trace requirement.

## Impact

- Code: `src/guard-profiles.ts`, `src/auditor.ts`, `src/gates.ts`,
  `index.ts`.
- Tests: `test/guard-profiles.test.ts`, `test/gates.test.ts`,
  `test/audit.test.ts`, `test/console.test.ts`,
  `test/external-access.test.ts`.
- Docs: README 4.2, 6, 7 and 7.2, CHANGELOG. The standalone skill has
  no guard or gates, so it is unaffected.
