# Tasks: Support OpenCode v1 and v2 from one package

## 1. Dependencies and project scaffolding

- [ ] 1.1 Add `@opencode/plugin` at an exact version to
  `package.json` beside `@opencode-ai/plugin` and verify
  `bun install --frozen-lockfile` resolves both without
  conflict
- [ ] 1.2 Update `package.json` `engines.opencode` and
  `peerDependencies` to declare the supported host ranges
  (v1 `>=1.18.29` and the supported v2 range) while keeping
  the `@opencode/plugin` dependency itself exact-pinned per
  FR-125 (never a floating range), and verify
  `npm run verify:package` still passes

## 2. Dual-runtime export

- [ ] 2.1 Refactor `index.ts` default export to
  `{ ...Plugin.define({ id: "opencode-supervisor", setup }),
  server }` keeping current `server()` logic intact and
  verify `bun run typecheck` passes with both SDKs
- [ ] 2.2 Implement v2 adapter in `index.ts` mapping
  `ctx.event.subscribe`,
  `ctx.tool.hook("execute.before"/"after")`,
  `ctx.tool.transform`, `ctx.session.hook("context")`, and
  cleanup via `setup` return, and verify `bun run typecheck`
  passes
- [ ] 2.3 Preserve shared session state and pure `src/`
  modules unchanged for both adapters and verify existing v1
  suites `bun test` and `npm run test:node` pass unchanged
- [ ] 2.4 Keep per-session data (goal, agent, command,
  parentID) sourced from session events in the v2 adapter,
  never from `ctx.location` (design D4), and cover the
  sourcing with a unit test
- [ ] 2.5 Wrap each v2 adapter wiring (hook registration,
  domain access) in per-feature error boundaries implementing
  FR-124: convenience features disable with a logged error
  and a memo or console degradation notice; security wiring
  attempts every v2 registration path before declaring a
  guard inactive, then records the inactive guard as an
  eviction-protected agent-console report record (a reserved
  system slot outside FR-035's cap-5 oldest-drop semantics)
  plus a load-time log entry, where the memo MAY repeat the
  notice but is never its only carrier, and fails closed when
  its registered check throws; the supervised session is
  never interrupted, verified with unit tests including the
  report-flood eviction case

## 3. External-access adaptation for v2 permissive default

- [ ] 3.1 Update `src/external-access.ts` and `index.ts`
  gating to enforce supervisor opt-in on v2 (enabled false
  means no gating, enabled true blocks external writes
  regardless of host core) and verify with unit tests in
  `test/external-access.test.ts` that v2-mocked context blocks
  as expected
- [ ] 3.2 Add or extend v2-aware tests for external-access
  gate covering FR-082/FR-088/FR-089 scenarios and verify
  `bun test` passes

## 4. Runtime API compatibility

- [ ] 4.1 Audit `index.ts` and `src/` for Bun-only APIs
  (`Bun.*`, `bun:` imports) and document finding in
  `design.md` or code comment, verify via
  `grep -R "Bun\." index.ts src/` returning no matches
- [ ] 4.2 Make the `index.ts` bounded read helper
  Node-portable: probe for `fs.openSync` with `O_NONBLOCK` at
  runtime and, when absent, fall back to a truly bounded read
  — open, stat, then read at most the bound's bytes — never
  `readFileSync`-then-check-size, preserving FR-131's byte
  bound and error-value contract, and verify `bun test` and
  the v2 smoke leg pass
- [ ] 4.3 Add build-time check (script or CI grep) that
  fails on `Bun.` usage and verify it runs in CI

## 5. CI v2 verification leg

- [ ] 5.1 Add pinned v2 binary version and its SHA256 digest
  to `.github/workflows/ci.yml` env (with pin-consistency
  check like gaze pins; construct the download URL from the
  pinned version's official OpenCode release channel, verify
  the download against the digest, and fail on mismatch or on
  a URL not constructed from the pinned version) and verify
  workflow YAML parses
- [ ] 5.2 Add CI job that installs pinned v2, loads built
  package as `plugins` entry, and exercises goal capture,
  audit pass/fail, tool-guard block, argument repair, text
  tool-call recovery, memo/console, and external gate, and
  verify job runs and gates PR on failure
- [ ] 5.3 Ensure existing v1 CI jobs (`test`, `test-node`,
  `gaze-gate`, `gaze`) remain required and verify `check`
  job still passes when v2 leg passes

## 6. Modes, repair, and documentation

- [ ] 6.1 Verify `repair-only` mode, tool-arg repair,
  text tool-call recovery, memo and console tools work on v2
  adapter (or note gap) and cover with v2 smoke harness;
  verify v2 leg exercises `mode: "repair-only"` path
- [ ] 6.2 Update `README.md` supported-versions section to
  list OpenCode v1 >=1.18.29 and pinned v2 range, plus v2
  behavior notes and external-access host-default
  clarification, and verify rendered README reads correctly
- [ ] 6.3 Update `CHANGELOG.md` Unreleased entry and ensure
  `scripts/verify-package.mjs` includes new export and both
  SDK entries, verifying `npm run verify:package` passes
- [ ] 6.4 Update `AGENTS.md` (Project Structure, Build & Test
  Commands, CI workflow description, Architecture table) for
  the dual export, the `@opencode/plugin` dependency, and the
  CI v2 leg, and verify rendered AGENTS.md reads correctly

## 7. Integration verification

- [ ] 7.1 Run full verification `bun run typecheck`,
  `bun test`, `npm run test:node`, `npm run verify:package`
  and v2 leg locally (or in CI) and confirm all green
- [ ] 7.2 Confirm README compatibility claim matches runtime
  probe (v1 1.18.29 `server()` and v2 `setup()` both load
  same tarball) with manual install test on both hosts
