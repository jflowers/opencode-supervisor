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
  active in full mode (tool guard, external-access
  gate, protected-state check), with repair still
  working in `repair-only` mode.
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

### Removed Capabilities

- None — this change removes no capability.

## Constitution Alignment

- **I. Never Break the Session**: the false v2 wiring
  attempts are themselves a session-hygiene failure —
  nine error lines printed over the app's screen. The
  fix makes `setup()` fail silent on an unverified
  host: no log, no state change, no exception, and
  the verification is exception-safe so a hostile
  `ctx` cannot crash the session.
- **II. The Engineer's Rules Hold**: guard wiring is
  untouched — a verified v2 host keeps every
  registration boundary, and v1 guard blocking is
  unchanged and re-proven on the real binary.
- **III. Everything Is Bounded**: the change removes
  state mutation from the unverified path; the
  degradation registry stays structurally bounded.
- **IV. Findings Must Be Fair**: the nine lines are
  false findings — the exact class that trains
  engineers to ignore the supervisor. Removing them
  restores signal; the tests show what is still
  reported on a real v2 host (FR-136).
- **V. A Good Neighbor**: diagnostics stay in
  OpenCode's log; the fix removes terminal-printed
  noise. No new runtime dependencies.
- **VI. Tests Prove Behavior**: FR-133 through
  FR-138 each carry a test, including real-binary
  checks on the v1 terminal leg mirroring the v2 leg;
  tests run under both Bun and Node without network
  access or developer configuration.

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
- Rollout: publish as a patch release (e.g. 2.17.1)
  and bump the fleet pin per the existing rollout
  process; archive the change with
  `openspec archive fix-false-v2-errors-in-v1-terminal-app`
  after approval.
