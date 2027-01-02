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
returning `() => {}`. Verification checks the v2
`Plugin.Context` structural invariants the facade
needs before any wiring can run, not mere truthiness:
`ctx` is a non-null object, `ctx.location` is a
non-null object whose `directory` is a string, and
`ctx.app` is present.
The 1.19.0 terminal ctx is distinguished by its
missing `location` — the first thing the facade
reads — and its missing `app`. Probed on the real
hosts: the 2.7.0 setup ctx carries `location` and
`app` and no `client` (the facade exists because
v2 exposes no v1-style client), so `client` cannot
gate; the 1.19.0 terminal ctx carries neither. The
registration domains
(`ctx.event.subscribe`, `ctx.tool.hook`,
`ctx.tool.transform`, `ctx.session.hook`) do not gate
verification: on a verified host a missing or
throwing registration domain is a per-wire failure
handled by the FR-124 boundaries (Decision 4), so
FR-136 reporting is preserved. The verification is
exception-safe: the structural reads run inside a
try/catch, and any error thrown while reading `ctx`
(a throwing getter, a null or primitive `ctx`) is
treated as not-v2, so no exception escapes `setup()`
on the unverified path.
Alternative rejected: checking only `ctx != null` —
insufficient, terminal host may pass object-like
`ctx`. Also rejected: gating on the registration
domains — a real v2 host with a broken domain must
still wire the rest and report (FR-136).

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

Decision: add a CI job that installs a pinned
`opencode 1.19.0` binary from official release
channels (URL built from the pinned version, SHA256
digest verified before use, off-channel fetch fails),
launches the terminal app with this plugin, captures
its output, and fails on `v2 adapter` presence. The
same job exercises the guards on the real binary —
a tool-guard block, an external-access gate block, a
protected-state check block in full mode, and
argument repair in `repair-only` mode — mirroring
the v2 leg's `opencode run` scenarios. The job is
wired into the required `check` aggregation so a
pull request cannot merge while it fails.

Alternative: unit mock only — rejected; must prove
the real v1 terminal host no longer emits and the
guards still block.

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
