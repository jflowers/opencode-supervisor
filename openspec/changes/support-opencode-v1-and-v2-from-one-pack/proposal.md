# Proposal: Support OpenCode v1 and v2 from one package

## Why

OpenCode v2 does not run v1 plugins, so the fleet that
loads this plugin on every agent cannot move to v2 until a
single published package works on both runtimes.

## What Changes

- Change the package entry to the dual-runtime shape
  `export default { ...Plugin.define({ id, setup }), server() }`
  where v1 (>=1.18.29) calls `server()` and v2 calls `setup()`.
- Add `@opencode/plugin` as an exact-pinned dependency beside
  the existing v1 SDK (`@opencode-ai/plugin`).
- Keep the existing v1 test suites passing unchanged under the
  new export.
- Add CI that loads the built package in a pinned v2 binary and
  exercises its behavior there.
- Ensure `repair-only` mode, tool-argument repair, external
  access supervision, text tool-call recovery, and other
  supervisor behaviors work on v2; document any gap in README.
- Adapt external-access supervision for v2's default that
  permits paths outside the project.
- Update README to state supported OpenCode versions.
- Verify the plugin uses no Bun-only APIs unavailable in v2's
  runtime, or replace them.

## Capabilities

### New Capabilities

- `opencode-compat`: Single-package compatibility with both
  OpenCode v1 and v2 runtimes, exact dependency pinning for
  the v2 SDK, supported-version documentation, and CI
  verification on both runtimes. This capability owns the dual
  export contract, the v2 SDK dependency, the v2 CI leg, and
  the compatibility claim in README.

### Modified Capabilities

- `external-access`: External-path detection and grant
  coverage must account for v2 allowing external paths by
  default, while the supervisor gate remains opt-in.

## Impact

- Code: `index.ts` entry (dual export), `src/` modules for any
  runtime-adapter changes, `package.json` dependencies and
  `exports`/`engines`/`peerDependencies`. Constitution
  Principle V (no runtime dependencies) is set aside
  deliberately: v2's plugin contract requires importing
  `Plugin.define` from `@opencode/plugin`, exact-pinned, and
  it is the only added runtime dependency.
- CI: `.github/workflows/ci.yml` gains a v2 leg (pinned binary,
  package load, behavior smoke test); existing v1 legs stay.
- Docs: `README.md` (supported versions, compatibility notes,
  v2 behavior gaps if any), `CHANGELOG.md` Unreleased entry,
  `AGENTS.md` (Project Structure, Build & Test Commands, CI
  description, Architecture table).
- Build verification: `scripts/verify-package.mjs` must include
  new entry semantics.
- No fleet pin bump here; rollout is held for the ripwire trial
  per scope guard. Epic gh-hud#1105 progress is tracked
  separately.
