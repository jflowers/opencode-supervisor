---
topic: error-handling
tier: draft
compiled_at: 2026-12-08T05:58:50Z
compiled_by: dewey-distill-auto
synthesis_model: gpt-6.2-sol
sources:
  - error-handling-20261025T213013-jay-flowers
  - error-handling-20261025T213028-jay-flowers
  - error-handling-20261031T181809-jay-flowers
---

# error-handling

## Isolate failures at the item boundary

In a fail-open collection loader, handle each file read separately: skip the unreadable file, log a warning, and retain the directives from readable files [error-handling-20261025T213013-jay-flowers]. Reserve the empty-set fallback for directory-level failures, not individual read failures [error-handling-20261025T213013-jay-flowers].

In opencode-supervisor’s `loadDirectiveFiles`, `fs.readFileSync` ran inside `.map` under the directory-level `try`, so a single `EACCES` caused the loader to return `[]` without warning, silently disabling all directive enforcement despite FR-032’s per-file skip-and-warn requirement [error-handling-20261025T213013-jay-flowers].

## Validate parsed configuration before accessing it

`JSON.parse` accepts `null` and other primitives, so catching parse errors alone does not protect property access after parsing [error-handling-20261025T213028-jay-flowers]. Before reading properties from parsed configuration, check `typeof parsed === 'object' && parsed !== null`, or keep property access inside the same guarded region so that failures take the fail-open path [error-handling-20261025T213028-jay-flowers].

In opencode-supervisor’s `src/directives.ts`, a `supervisor` fence containing `null` crashed the entire plugin load despite FR-032’s fail-open contract [error-handling-20261025T213028-jay-flowers].

## Keep shared promise waits fail-open

When consumers wait on a `Set` of in-flight promises, prescribe `Promise.allSettled` or require registered promises to resolve, so one rejected continuation does not throw in every waiter [error-handling-20261031T181809-jay-flowers]. Define the handling for all three outcomes—settlement, timeout, and rejection—and treat rejection as settled while logging it [error-handling-20261031T181809-jay-flowers].

In iteration 2 of the opencode-supervisor repair-trace-check-pipeline spec review, task 5.2 prescribed `await Promise.race([Promise.all(pending), timeout])` for the FR-067 guard wait [error-handling-20261031T181809-jay-flowers]. A rejected audit continuation could reject the race before the timeout and throw out of `tool.execute.before`, making the guard fail closed by crashing rather than honoring FR-005’s fail-open posture [error-handling-20261031T181809-jay-flowers].
