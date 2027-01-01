# Design: Support OpenCode v1 and v2 from one package

## Context

See `proposal.md` for motivation. Current plugin is a v1-only
module: `index.ts` exports `{ server }` via `@opencode-ai/plugin`
and uses `PluginInput.client` with hooks `event`,
`chat.message`, `tool.execute.before/after`, `tool` map, and
`experimental.chat.messages.transform`. Tests run on v1 hosts
only. CI runs `bun test` and Node 22.18 legs, plus typecheck
and package verification, but no v2 binary.

OpenCode v2 introduces `Plugin.define({ id, setup })` from
`@opencode/plugin`, a `ctx` that aggregates session, tool,
permission, storage, and other domains, and renames hooks
(`event` to `ctx.event.subscribe`, `tool.execute.before` to
`ctx.tool.hook("execute.before")`, `chat.message` to
`ctx.session.hook("prompt"/"context")`, `tool` map to
`ctx.tool.transform`, etc.). V1 object entrypoints with
`server()` remain supported from 1.18.29 onward. The v2
`ctx.location.directory` is per-plugin instance, not per
session, and `external_directory` is allowed by default.

## Goals / Non-Goals

**Goals:**

- Ship one npm tarball whose default export satisfies both V1
  and V2 loaders, with no separate entry points.
- Keep every existing v1 test green without edits, and add a
  v2 CI leg that loads the same built package in a pinned v2
  binary and exercises behavior.
- Preserve `repair-only`, tool-arg repair, external-access,
  text tool-call recovery, memo, console tools, and guard
  semantics on v2, or document gaps explicitly.
- Pin `@opencode/plugin` at an exact version beside the v1
  SDK, and declare supported OpenCode ranges in README.

**Non-Goals:**

- Fleet pin bump or rollout; held for ripwire trial.
- New supervisor behaviors beyond v2 parity.
- Supporting v1 below 1.18.29; older hosts need a prior
  package version.

## Decisions

### D1: Dual export shape `...Plugin.define(), server()`

Default-export an object spreading `Plugin.define({ id:
"opencode-supervisor", setup })` plus `async server()` that
returns the current v1 hook map. V1 loads `server()`; v2 loads
`setup()`. The shared `id` scopes v2 storage and satisfies
the v2 requirement. Alternative of separate entry points was
rejected: it violates the single-package Done when and
complicates `opencode.json` plugin arrays.

### D2: Add `@opencode/plugin` at an exact version

Add `@opencode/plugin` (exact, no range) as a runtime
dependency; keep `@opencode-ai/plugin` for v1 types. Build
imports `Plugin` only from the v2 package for the define call;
v1 hook types stay from the v1 SDK until fully ported.
Alternative of peer-only dependency was rejected: a range lets
hosts resolve mismatched `Plugin.define` shapes silently.
Constitution Principle V says the published package SHOULD
have no runtime dependencies; this change sets that SHOULD
aside deliberately and records the reason per Governance:
OpenCode v2's plugin contract requires importing
`Plugin.define` from `@opencode/plugin` for the dual export,
the exact pin prevents silent drift, and it is the only
added runtime dependency.

### D3: One implementation, two adapters

Keep pure `src/` modules unchanged (they are host-agnostic).
Move hook wiring into two adapters called from `setup(ctx)`
and `server()`: v2 maps `event` to `ctx.event.subscribe` with
AbortController cleanup, `tool.execute.before/after` to
`ctx.tool.hook`, `tool` tools to `ctx.tool.transform`, memo to
`ctx.session.hook("context")`, etc., per the migrate table.
`server()` keeps the current wiring. Shared session state and
logic (audit, guard, memo, repair) stay in the common layer
to avoid drift. Each adapter wiring runs inside a per-feature
error boundary per FR-124: a convenience feature that fails
to wire disables itself with a logged error and a degradation
notice, while security wiring (tool guard, external-access
gate, protected-state check) attempts every v2 registration
path before declaring a guard inactive, records an inactive
guard as an eviction-protected agent-console report record
(a reserved system slot outside FR-035's cap-and-oldest-drop
semantics) plus a load-time log entry — the memo only
repeats the notice and is never its sole carrier — and fails
closed when its registered check throws. A wiring failure
never interrupts the supervised session. Alternative of
duplicating `src/` was rejected for maintenance cost.

### D4: Session vs location semantics

Record v2 `ctx.location` only at setup for logging and plugin
load tracking; per-session data (goal, agent, command,
parentID) continues to come from session events, not from
`ctx.location`, which is static per plugin instance. This
avoids mis-attributing a sibling session's directory as the
active session's.

### D5: External-access on v2 permissive core

Do not change the supervisor's opt-in semantics: `externalAccess
.enabled: false` means no gating on both hosts, even though v2
core allows external paths. When enabled, the supervisor's gate
runs before host permission and blocks external writes lacking a
grant, independent of host `external_directory`. Document the
host default difference in README and spec. Alternative of
deferring to host permission was rejected: it would silently
downgrade protection on v2.

### D6: Bun-only API audit

Inspect current usage: `node:fs`, `node:path`, `node:os`,
`import.meta.url`, `Buffer`, `setTimeout`. No `Bun.` APIs are
present. Verify v2 runtime exposes the same Node layer; if any
API is missing (e.g., `fs.constants.O_NONBLOCK` semantics),
replace with a Node-portable fallback that preserves
`readBoundedFile`'s per-file byte bound and error-value
contract. The fallback is a truly bounded read — open, stat,
then read at most the bound's bytes — never
`readFileSync`-then-check-size, and FR-131's three
error-value cases hold on it: an oversize file, a
non-regular file, and an unreadable file each report an
error value rather than throwing or returning content. Add a
build-time grep for `Bun.` to prevent regression. Alternative
of keeping Bun types only was rejected: runtime mismatch
would surface only in v2 CI.

### D7: CI v2 leg as a separate job

Add a CI job that fetches a pinned v2 binary (version pinned in
workflow env, checked for consistency like gaze pins), verifies
the download against a pinned SHA256 digest and fails on
mismatch before the binary runs, installs the built package,
and runs a smoke harness: goal capture, audit pass/fail,
tool-guard block, argument repair, text tool-call recovery,
memo and agent-console behavior, external-access gate, and
`repair-only` path. Keep v1 jobs (Bun, Node 22.18) as gates.
V2 failures block the PR. Alternative of manual v2 testing was
rejected: fleet cannot move without automated proof.

## Risks / Trade-offs

- **Host API drift:** V2 renames many hooks; missing or
  renamed domain (e.g., `chat.message` to `prompt` vs
  `context`) could leave a hook unregistered and silent. →
  Mitigation: table-driven mapping from docs, plus v2 CI that
  asserts each hook fires.
- **Dual SDK type clash:** Exact pin may lag a v2 host that
  updated its SDK minor. → Mitigation: pin to the v2 binary's
  documented SDK version; bump both in the same PR when the
  fleet moves.
- **Bun runtime gap:** If v2 plugins run in a restricted
  Node without `fs.openSync(O_NONBLOCK)`, bounded reads could
  change behavior. → Mitigation: runtime probe in D6 and
  fallback to a truly bounded read (open, stat, then read at
  most the bound's bytes), preserving FR-131's byte bound and
  error-value contract.
- **External permissive default confusion:** Users on v2 may
  expect host `external_directory: "allow"` to bypass the
  supervisor. → Mitigation: spec clarifies gate is independent;
  block reason and README explain the grant path.
- **Id collision:** `Plugin.define` id must be stable across
  versions. → Mitigation: reuse `opencode-supervisor` as id,
  matching current `PLUGIN_ID`.

## Migration Plan

1. Implement dual export and v2 adapter behind the same build;
   verify `bun run typecheck` passes with both SDKs.
2. Run existing v1 suites (`bun test`, `npm run test:node`);
   keep them green.
3. Add v2 CI leg with pinned binary and smoke harness; keep
  v1 gates required.
4. Audit Bun APIs, add grep check, fix any gap.
5. Update README with supported versions and any v2 gaps;
   update `package.json` engines/peerDependencies.
6. Verify package tarball contains `index.ts` and `src/`
   plus both SDK type hints via `verify:package`.
7. Rollback: revert entry change; package reverts to v1-only.
   No data migration is needed; fleet stays on prior version.

## Open Questions

None that would change specs or tasks. Any v2 API absence
found during D6 is handled as a fix within the planned tasks.
