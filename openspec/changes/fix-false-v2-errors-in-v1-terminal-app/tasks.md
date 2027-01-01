# Tasks

## 1. Host detection fix

- [ ] 1.1 Add `isV2Context(ctx)` guard in `index.ts` that returns true only when `ctx` is a real OpenCode v2 `Plugin.Context` (required domains/callables present) and verify `bun run typecheck` passes
- [ ] 1.2 Move `v2DegradationRecords.length = 0` and `hostRuntime = 'v2'` behind the verified-v2 branch so a v1 `setup()` no-op causes no logs, no degradation records, no hostRuntime change; verify `bun test` passes
- [ ] 1.3 Ensure `setup()` never calls `server()` and `server()` never calls `setup()` on the no-op path; verify `grep -n hostRuntime index.ts` shows `v2` assignment only inside verified branch

## 2. v1 terminal quiet verification

- [ ] 2.1 Add reproduction test that simulates v1 terminal host calling `setup()` with non-v2 ctx (or undefined) asserting no `v2 adapter:` log output and no degradation records (FR-133, FR-134)
- [ ] 2.2 Add test that `setup()` no-op leaves `server()` functional (registers hooks) and `hostRuntime` stays `v1` on repeated calls (FR-135)
- [ ] 2.3 Add tests that full mode and `repair-only` mode on v1 (including simulated terminal host after no-op) still block via tool guard, external-access gate, and protected-state check, and repair recovers malformed args (FR-137)

## 3. v2 failure reporting preserved

- [ ] 3.1 Add test for verified v2 host with missing `ctx` domain asserting convenience failure logs `wiring failed — … disabled` and security failure logs `wiring failed — <guard> inactive` plus eviction-protected record (FR-136, FR-124)
- [ ] 3.2 Run `bun test` and `npm run test:node` and verify all suites pass (incl. prior `v2-adapter.test.ts` updated for new guard)

## 4. CI v1 terminal gate

- [ ] 4.1 Add CI job step (orExtend `.github/workflows/ci.yml`) that fetches pinned OpenCode v1 `1.19.0` terminal binary with SHA verification (URL built from version, fail on mismatch or off-channel URL), loads the built package via `opencode.json` plugin entry, and fails if any captured log contains `v2 adapter`
- [ ] 4.2 Verify `npm run check:bun-usage` and `npm run verify:package` still pass; pin versions/digests in workflow `env` and keep pin-check logic consistent

## 5. Docs

- [ ] 5.1 Update `README.md` compatibility note to state expected `setup()` no-op on v1 and `AGENTS.md` architecture table if host detection changed; verify `npm run check:bun-usage` passes
- [ ] 5.2 Update `CHANGELOG.md` Unreleased entry to describe fix and reference originating issue 196

## Workflow follow-up

- Request review, address feedback, and archive after approval via `openspec archive fix-false-v2-errors-in-v1-terminal-app`.
- Publish as patch release (e.g. 2.17.1) and bump fleet pin via `habanero/hud#1105` per existing rollout process.
