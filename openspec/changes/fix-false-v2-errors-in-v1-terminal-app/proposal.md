# Proposal: Fix false v2 errors in v1 terminal app

## Why

`opencode-agent-supervisor@2.17.0` prints nine false
`v2 adapter: … wiring failed — the <feature> inactive`
errors when loaded in the OpenCode v1 terminal app
(`opencode 1.19.0`, `opencode` binary). The messages
are noise from the v2 adapter running inside a v1 host
and MUST be eliminated without weakening real v2
failure reporting.

## What Changes

- Change `setup(ctx)` detection so a non-v2 host does
  not run v2 wiring: no v2 log messages, no degradation
  records, no `hostRuntime` change, no side effects.
- Ensure real v2 wiring failures remain reported (log +
  memo/agent-console for convenience vs guard features)
  per existing FR-124.
- Add a regression check that the v1 terminal app no
  longer emits v2 messages and that guards remain
  active (tool guard, external-access gate,
  protected-state check) in both full and `repair-only`
  modes.
- Keep `opencode serve` behavior unchanged.
- Update docs and `AGENTS.md` if host-detection
  behavior changes.

## Capabilities

### New Capabilities

- None — this change fixes an existing capability.

### Modified Capabilities

- `opencode-compat`: Dual-runtime host detection and
  failure reporting. The spec MUST require that `setup()`
  called by a v1 host does nothing observable (no wiring,
  no logs, no degradation state), while a real v2 host
  with a broken `ctx` still reports failures.

## Impact

- Code: `index.ts` `setup(ctx)` entry, host-runtime
  detection, v2 adapter wiring guards, log filtering.
- Tests: new/updated tests for v1-no-v2-noise,
  guard-still-blocks assertions, and v2-real-failure
  reporting.
- CI: additional check running the v1 terminal binary
  (`opencode 1.19.0` shape) asserting zero v2 messages.
- Docs: `README.md` compatibility note, `AGENTS.md`
  architecture table if detection changes.
- No dependency changes; `@opencode/plugin` pin and
  `@opencode-ai/plugin` peer remain.
