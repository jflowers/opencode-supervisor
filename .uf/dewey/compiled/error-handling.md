---
topic: error-handling
tier: draft
compiled_at: 2026-12-29T14:56:28Z
compiled_by: dewey-distill-auto
synthesis_model: gpt-6.2-sol
sources:
  - error-handling-20261025T213013-jay-flowers
  - error-handling-20261025T213028-jay-flowers
  - error-handling-20261031T181809-jay-flowers
  - fail-open-parsing-20261025T213026-jay-flowers
  - observability-20261026T014823-jay-flowers
---

# error-handling

## Isolate failures at the item boundary

In a fail-open collection loader, handle each file read separately: skip the unreadable file, log a warning, and retain the directives from readable files [error-handling-20261025T213013-jay-flowers]. Reserve the empty-set fallback for directory-level failures, not individual read failures [error-handling-20261025T213013-jay-flowers].

In opencode-supervisor’s `loadDirectiveFiles`, `fs.readFileSync` ran inside `.map` under the directory-level `try`, so a single `EACCES` caused the loader to return `[]` without warning, silently disabling all directive enforcement despite FR-032’s per-file skip-and-warn requirement [error-handling-20261025T213013-jay-flowers].

## Validate parsed configuration before accessing it

`JSON.parse` accepts `null` and other primitives, so catching parse errors alone does not protect property access after parsing [error-handling-20261025T213028-jay-flowers]. Before reading properties from parsed configuration, check `typeof parsed === 'object' && parsed !== null`, or keep property access inside the same guarded region so that failures take the fail-open path [error-handling-20261025T213028-jay-flowers].

For fenced or embedded JSON that must contain an object, use the full shape check `typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)` and warn and skip when it fails [fail-open-parsing-20261025T213026-jay-flowers]. Add regression tests for both `null` and array input [fail-open-parsing-20261025T213026-jay-flowers].

In opencode-supervisor’s `src/directives.ts`, a `supervisor` fence containing `null` crashed the entire plugin load despite FR-032’s fail-open contract [error-handling-20261025T213028-jay-flowers].

## Make ignored entries visible in fail-closed gates

When a block reason tells an engineer to edit a file the gate will re-read, log a warning for each dropped entry or include the validation failure in the block reason [observability-20261026T014823-jay-flowers]. Otherwise, an engineer who mistypes a field or date gets the same block as if the entry were absent, with no diagnostic to distinguish the two [observability-20261026T014823-jay-flowers].

In opencode-supervisor’s approval gates (`opsx/directive-gates`), `parseApprovals` silently skipped malformed records and records with unparseable expiry dates [observability-20261026T014823-jay-flowers]. The same change warned on every dropped directive rule under FR-048 and included file-level errors in block reasons under FR-045 [observability-20261026T014823-jay-flowers].

## Keep shared promise waits fail-open

When consumers wait on a `Set` of in-flight promises, prescribe `Promise.allSettled` or require registered promises to resolve, so one rejected continuation does not throw in every waiter [error-handling-20261031T181809-jay-flowers]. Define the handling for all three outcomes—settlement, timeout, and rejection—and treat rejection as settled while logging it [error-handling-20261031T181809-jay-flowers].

In iteration 2 of the opencode-supervisor repair-trace-check-pipeline spec review, task 5.2 prescribed `await Promise.race([Promise.all(pending), timeout])` for the FR-067 guard wait [error-handling-20261031T181809-jay-flowers]. A rejected audit continuation could reject the race before the timeout and throw out of `tool.execute.before`, making the guard fail closed by crashing rather than honoring FR-005’s fail-open posture [error-handling-20261031T181809-jay-flowers].
