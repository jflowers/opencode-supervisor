# Design: Fix false v2 errors in v1 terminal app

## Context

See `proposal.md` — Why. `index.ts` currently exports
`{ ...Plugin.define({ id, setup }), server }`.
v1 (`>=1.18.29`) calls `server()`, v2 calls `setup(ctx)`.
`setup()` today reuses `server()` via a facade and then
wires `ctx.event.subscribe`, `ctx.tool.hook`,
`ctx.tool.transform`, `ctx.session.hook` with per-wire
error boundaries. `hostRuntime` flips to `v2` eagerly and
`v2DegradationRecords` is cleared on every `setup()`.
Loaded in `opencode 1.19.0` terminal app the plugin
emits nine `v2 adapter: ... wiring failed` lines even
though v1 `server()` already registered.

Repro key factors: `opencode` terminal binary loads the
plugin, `XDG_CONFIG_HOME` empty, plugin via package
plus shim `opencode/plugin/supervisor.ts`.

## Goals / Non-Goals

Goals: eliminate v2 noise on v1 terminal, keep v2 real
failures visible, keep v1 guards active, add
regression gate.

Non-Goals: changing `server()` behavior, changing SDK
pins, broad v1/v2 refactor, fleet rollout.

## Decisions

### 1. Host verification before any wiring

Decision: `setup()` must verify it runs on a real
OpenCode v2 host before touching state or logging.
`undefined`/incompatible `ctx` causes immediate no-op
returning `() => {}`. Verification checks structural
invariants of the v2 `Plugin.Context` contract, not
mere truthiness: required top-level domains exist and
have expected callables (e.g. `ctx.event.subscribe` is
function, `ctx.tool.hook`/`transform` are functions,
`ctx.session.hook` is function, `ctx.client` present).
Alternative rejected: checking only `ctx != null` —
insufficient, terminal host may pass object-like `ctx`.

Why: satisfies FR-134 and eliminates FR-133. Fail
early avoids side effects listed in spec (logs,
hostRuntime, degradation records, registration
attempts).

### 2. Do not set hostRuntime or clear records until verified

Decision: move `v2DegradationRecords.length = 0` and
`hostRuntime = 'v2'` behind the verification gate.
No state mutation occurs on verified-false path.

Alternative rejected: eager `v2` mark with later
rollback — leaks state if terminal and server share
module instance (second thing to rule out).

### 3. No cross-entry delegation

Decision: `setup()` must not call `server()` unless
verified v2; `server()` must not call `setup()`. The
facade (`startV2Server`) runs only after verification.
Verifies FR-135 and eliminates shared-instance leak.

Alternative: let `setup()` delegate to `server()` for
shared logic then roll back — rejected per shared
module risk.

### 4. Preserve FR-124 error boundaries on verified v2

Decision: all six registration wrappers
(`registerConvenience`, `wireV2EventBus`,
`wireV2ToolBefore/After`, `wireV2ConsoleTools`,
`registerContextStandingAndMemo`,
`registerPromptGoalCapture`) stay unchanged once past
verification; convenience vs security degradation
handling, eviction-protected record, and log wording
remain.

Why: satisfies FR-136 unchanged; fix is purely the
pre-wiring gate.

### 5. CI: v1 terminal smoke

Decision: add a job step that launches
`opencode 1.19.0` terminal host with this plugin,
captures logs, and fails on `v2 adapter` presence.
Reuse existing v2 leg binaries where possible; add
pinned v1 binary fetch with SHA verification analogous
to v2 leg.

Alternative: unit mock only — rejected; must prove
real v1 terminal host no longer emits.

## Risks / Trade-offs

- Over-strict verification could hide real v2 failures
  → Mitigation: verification mirrors SDK type, covered
  by existing v2 leg (FR-127) plus new v2 failure
  reporting test (FR-136).
- v2 SDK shape drift breaks detection → Mitigation:
  pin `@opencode/plugin` exact (FR-125), test against
  pinned version.
- Module-shared instance impossible to fully test in
  unit → Mitigation: integration test loads terminal
  + serve sequentially asserting hostRuntime stays v1.

## Migration Plan

- Change is backward compatible, no migration.
- Rollback: revert `setup()` early-return and restore
  prior unconditional wiring (returns to noisy 2.17
  behavior).
- Deploy via normal npm publish as patch (e.g.
  2.17.1); fleet pin update via ops/hud#1105.

## Open Questions

- None — detection contract is specified; pin
  versions and binary SHAs filled in tasks.
