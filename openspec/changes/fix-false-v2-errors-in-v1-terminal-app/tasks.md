# Tasks

## 1. Host detection fix

- [x] 1.1 Add `isV2Context(ctx)` in `index.ts`: true
  only when `ctx` is a non-null object,
  `ctx.location` is a non-null object whose
  `directory` is a string, and `ctx.app` is
  present. Wrap the reads in a
  try/catch so a throwing getter, null, or primitive
  reads as not-v2. Keep the registration domains
  (`event.subscribe`, `tool.hook`, `tool.transform`,
  `session.hook`) outside the gate (FR-134, FR-136).
  Verify `bun run typecheck` passes.
- [x] 1.2 Move `v2DegradationRecords.length = 0` and
  `hostRuntime = 'v2'` behind the verified-v2 branch
  so a v1 `setup()` no-op causes no logs, no
  degradation records, and no `hostRuntime` change.
  Verify `bun test` passes.
- [x] 1.3 Ensure `setup()` never calls `server()` on
  the no-op path and `server()` never calls
  `setup()`; verify `grep -n hostRuntime index.ts`
  shows the `v2` assignment only inside the verified
  branch.

## 2. v1 terminal quiet verification

- [x] 2.1 Add a reproduction test that simulates a
  v1 terminal host calling `setup()` with a non-v2
  `ctx` (or undefined) asserting no `v2 adapter:`
  log output and no degradation records (FR-133,
  FR-134).
- [x] 2.2 Add a test that a `setup()` no-op leaves
  `server()` functional (registers hooks) and
  `hostRuntime` stays `v1` on repeated calls
  (FR-135).
- [x] 2.3 Add tests that full mode on v1 (including
  a simulated terminal host after the no-op) still
  blocks via the tool guard, external-access gate,
  and protected-state check, and that `repair-only`
  mode still repairs malformed args with guards off
  per their own specs (FR-137).
- [x] 2.4 Add an integration test that exercises
  both entry points on one module instance —
  `setup()` with a non-v2 `ctx` followed by
  `server()`, and the reverse order — asserting
  `hostRuntime` stays `v1`, no v2 degradation
  records leak into sessions, and v1 registration
  remains functional (FR-135).

## 3. v2 failure reporting preserved

- [x] 3.1 Add a test for a verified v2 host with a
  missing registration domain asserting a
  convenience failure logs `wiring failed — …
  disabled` and a security failure logs
  `wiring failed — <guard> inactive` plus an
  eviction-protected record (FR-136, FR-124).
- [x] 3.2 Run `bun test` and `npm run test:node` and
  verify all suites pass (including the prior
  `v2-adapter.test.ts` updated for the new guard).

## 4. CI v1 terminal gate

- [x] 4.1 Extend `.github/workflows/ci.yml` with a
  v1 leg: fetch the pinned OpenCode v1 `1.19.0`
  binary from its official release channel (URL
  built from the pinned version, SHA256 digest
  verified before use, off-channel fetch fails,
  fetch errors fail the leg rather than skip),
  start the terminal app with the built package via
  the `opencode.json` plugin entry, and fail if any
  captured log contains `v2 adapter` (FR-138).
- [x] 4.2 Extend the v1 leg to exercise the guards
  on the real binary: a tool-guard block, an
  external-access gate block, a protected-state
  check block in full mode, and argument repair in
  `repair-only` mode, mirroring the v2 leg's
  `opencode run` scenarios (FR-137, FR-138).
- [x] 4.3 Wire the v1 leg into the required `check`
  job and update `test/ci-check.test.ts` so the
  check-job contract covers it (FR-138). Keep the
  repo's CI conventions: actions pinned to full
  commit SHAs and minimal job permissions. Verify
  `npm run check:bun-usage` and
  `npm run verify:package` still pass; pin
  versions/digests in the workflow `env` and keep
  the pin-check logic consistent.

## 5. Docs

- [x] 5.1 Update `README.md` compatibility note to
  state the expected `setup()` no-op on v1; update
  the `AGENTS.md` architecture table for host
  detection and its CI description for the new leg;
  verify `npm run check:bun-usage` passes.
- [x] 5.2 Update `CHANGELOG.md` Unreleased entry to
  describe the fix and reference originating issue
  196.
