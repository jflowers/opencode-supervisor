# Spec Delta: opencode-compat

Allocation: This change allocates FR-124 through FR-132 to
`opencode-compat` (new capability). FR-133 through FR-149 is
reserved for future `opencode-compat` changes. Sibling
capabilities live in `openspec/specs/*/spec.md`.

## Purpose

Lets one published package run on both OpenCode v1 and v2
from a single build, with a declared compatibility contract,
pinned dependencies, and CI proof on both runtimes.

## ADDED Requirements

### Requirement: FR-124 Dual-runtime export shape

The package's default export MUST be an object that spreads
`Plugin.define({ id, setup })` from `@opencode/plugin` and
exposes `server()` for v1. OpenCode v1 (1.18.29 or newer)
MUST invoke `server()` and OpenCode v2 MUST invoke `setup()`;
both paths MUST load the same built artifact without separate
entry points. When a `ctx` domain, hook, or API the v2
adapter wires is absent, mismatched, or throws during
`setup()`, the plugin MUST NOT interrupt the supervised
session. A convenience feature (audit steering, memo
enrichment, text tool-call recovery, argument repair) MUST
fail open: log the error and disable only that feature, and
the degradation MUST be surfaced to the engineer through the
memo or agent console, not left log-only. Security wiring
(the tool guard, the external-access gate, the
protected-state check) MUST NOT degrade silently: the plugin
MUST attempt every registration path the v2 host exposes for
that wiring before declaring it inactive; when a security hook
cannot be registered on any path, the plugin MUST record the
inactive guard durably — an eviction-protected
agent-console report record plus a load-time log entry.
Eviction-protected means the record occupies a reserved
system slot in agent-console report storage that sits
outside FR-035's cap-and-oldest-drop semantics: a flood of
blocker or deviation reports MUST NOT evict it. The bounded
memo MAY repeat the notice but MUST NOT be its only carrier;
when the hook is registered but its check throws, the gate
MUST fail closed (block).

#### Scenario: v1 host calls server

- **GIVEN** the built package installed in an OpenCode v1 host
  at version 1.18.29 or newer
- **WHEN** the host loads the plugin
- **THEN** it calls the default export's `server()` and the
  plugin registers all hooks, tools, and transforms

#### Scenario: v2 host calls setup

- **GIVEN** the built package installed in an OpenCode v2 host
- **WHEN** the host loads the plugin
- **THEN** it calls the plugin definition's `setup(ctx)` and
  the same behaviors register via `ctx` APIs

#### Scenario: missing ctx domain fails open

- **GIVEN** an OpenCode v2 host whose `ctx` lacks a domain the
  adapter wires, or one that throws during `setup()`
- **WHEN** the plugin loads
- **THEN** the error is logged, only the affected feature is
  disabled, the degradation is reported to the engineer, and
  the supervised session continues

#### Scenario: security wiring degradation is visible

- **GIVEN** an OpenCode v2 host where the tool-guard or
  external-access hook cannot be registered
- **WHEN** the plugin loads
- **THEN** the session continues, the agent console carries a
  persistent inactive-guard report record, and the load log
  names the unregistered guard

#### Scenario: degradation notice survives memo truncation

- **GIVEN** an OpenCode v2 host where the tool-guard hook cannot
  be registered and the memo is at its size bound
- **WHEN** the plugin loads
- **THEN** the agent-console report record still names the
  inactive guard

#### Scenario: inactive-guard notice survives a report flood

- **GIVEN** an OpenCode v2 host where the tool-guard hook
  cannot be registered and the agent-console report storage
  already holds its cap's count of blocker and deviation
  reports
- **WHEN** further blocker and deviation reports arrive and
  the oldest stored reports are dropped
- **THEN** the inactive-guard report record is not evicted
  and still names the unregistered guard

#### Scenario: one artifact serves both

- **GIVEN** a single `npm pack` tarball of the release
- **WHEN** it is installed on v1 and on v2 hosts
- **THEN** both hosts load without a version-specific entry
  point or separate package

### Requirement: FR-125 Pinned v2 SDK dependency

The package MUST declare `@opencode/plugin` as an exact-pinned
dependency at the version the v2 host under test uses, alongside
the existing v1 SDK (`@opencode-ai/plugin`). The v2 dependency
MUST NOT float as a range, and the package MUST build against
both SDKs without type conflicts.

#### Scenario: exact pin present

- **GIVEN** `package.json` of the release
- **WHEN** dependencies are inspected
- **THEN** `@opencode/plugin` appears as an exact version
  (no caret or tilde) next to `@opencode-ai/plugin`

#### Scenario: build succeeds with both SDKs

- **GIVEN** the repository with both SDKs installed
- **WHEN** `bun run typecheck` runs
- **THEN** it passes without type errors from the dual export

### Requirement: FR-126 Existing v1 tests remain green

All existing v1 test suites MUST continue to pass unchanged
under the dual export. No test file, harness, or assertion
MAY be rewritten to accommodate v2; only the plugin entry
wiring MAY change.

#### Scenario: v1 suite without edits

- **GIVEN** the repository after the change with no test edits
- **WHEN** `bun test` and `npm run test:node` run
- **THEN** every existing v1 test passes

### Requirement: FR-127 CI proves the package on a pinned v2 binary

CI MUST include a job that installs a pinned OpenCode v2
binary from official OpenCode release channels, constructing
the download URL from the pinned version; a binary fetched
from any other URL MUST fail verification even when its
bytes match the pinned SHA256 digest. The job verifies the
download against that pinned digest before use, loads the
built package as a plugin, and exercises its observable
behavior: the core supervision loop (goal capture, audit
pass/fail, a tool-guard block), argument repair, a text
tool-call recovery, memo and agent-console behavior, an
external-access gate decision, and the `repair-only` mode
path. The job MUST fail when the digest does not match, when
the package does not load, when hooks do not register, or
when a supervisor behavior under test diverges from the v1
result.

#### Scenario: v2 leg runs on every pull request

- **GIVEN** a pull request with the change
- **WHEN** CI runs
- **THEN** a v2 job installs the pinned v2 binary from its
  official release channel, verifies its digest, loads the
  package, and reports pass or fail

#### Scenario: digest mismatch fails the leg

- **GIVEN** a v2 binary download whose SHA256 does not match
  the pinned digest
- **WHEN** the v2 CI leg runs
- **THEN** the leg fails before the binary is used

#### Scenario: arbitrary download URL fails the leg

- **GIVEN** a v2 binary fetched from a URL not constructed
  from the pinned version's official release channel
- **WHEN** the v2 CI leg runs
- **THEN** the leg fails before the binary is used, even
  when the downloaded bytes match the pinned digest

#### Scenario: v2 leg fails closed on load failure

- **GIVEN** a build where `setup(ctx)` throws or fails to
  register
- **WHEN** the v2 CI leg runs
- **THEN** the leg fails

### Requirement: FR-128 Core supervisor behaviors on v2

On OpenCode v2, the supervisor behaviors in scope are
`repair-only` mode, tool-argument repair, text tool-call
recovery, the external-access gate, the memo and agent
console, and the core supervision loop. Each in-scope
behavior MUST either work on v2 with the same observable
outcome as on v1, exercised by the v2 CI leg (FR-127), or be
named individually in `README.md` under a v2 compatibility
note with the reason it does not apply. A blanket note that
does not name the behavior, or a silent fallback that hides
a gap, MUST NOT satisfy this requirement.

#### Scenario: repair-only mode on v2

- **GIVEN** `mode: "repair-only"` configured on a v2 host
- **WHEN** a tool call carries malformed arguments covered by
  the repair scope
- **THEN** the arguments are repaired before execution, or
  `README.md` names `repair-only` mode with the reason

#### Scenario: tool-arg repair on v2

- **GIVEN** a v2 host with the plugin enabled in full mode
- **WHEN** a tool call emits `{"questions": null}` where an
  array is required
- **THEN** deterministic repair or the repair model recovers
  the value, matching the v1 outcome, or `README.md` names
  tool-argument repair with the reason

#### Scenario: v2 leg reports per behavior

- **GIVEN** the v2 CI leg (FR-127) running against the built
  package
- **WHEN** the leg completes
- **THEN** it reports pass or fail for each in-scope behavior,
  and a behavior that diverges from the v1 outcome fails the
  leg unless `README.md` already names it with the reason

#### Scenario: named gap when not portable

- **GIVEN** an in-scope behavior that cannot be reproduced on
  v2 due to host API absence
- **WHEN** the feature ships
- **THEN** `README.md` names that behavior under a v2
  compatibility note with the reason

### Requirement: FR-129 v2 permissive external paths handled

FR-129 is allocated to `opencode-compat` but carries no
normative text of its own. The v2 external-path gate
contract — the gate remains opt-in on v2, an enabled gate
blocks external writes with no covering grant regardless of
the host's `external_directory` default, and the README
notes the host default difference — is owned by modified
FR-082 in the `external-access` capability, whose scenarios
cover both v2 behaviors. This requirement exists only to
keep the FR-124 through FR-132 allocation contiguous and
cross-references FR-082 as the single owner, so the gate
contract cannot drift between capabilities.

### Requirement: FR-130 Supported OpenCode versions documented

`README.md` MUST state the supported OpenCode versions for
both hosts, including the minimum v1 version (1.18.29) that
supports the object-entry `server()` shape. The statement MUST
appear in the install or compatibility section and MUST be
updated when the supported range changes.

#### Scenario: README lists both hosts

- **GIVEN** the repository after the change
- **WHEN** `README.md` is read
- **THEN** it names the supported v1 range (from 1.18.29) and
  the supported v2 range

### Requirement: FR-131 No Bun-only runtime dependency

The plugin MUST NOT depend on Bun-only APIs unavailable in v2's
plugin runtime. The implementation MUST use only Node-standard
APIs (`node:fs`, `node:path`, `node:os`) or APIs that v2's
runtime provides, or MUST provide a fallback. When a Node API
used by the bounded-read helper is unavailable in the v2
runtime (for example the `O_NONBLOCK` open flag), the fallback
MUST preserve the helper's contract: the same per-file byte
bound as the v1 callers, an oversize or non-regular file
reported as an error value rather than read, and an unreadable
file reported as an error value rather than thrown. A
build-time check MUST verify no `Bun.` import or global
remains.

#### Scenario: audit finds no Bun globals

- **GIVEN** the built package source
- **WHEN** a scan for `Bun.` and `bun:` imports runs
- **THEN** it finds no remaining Bun-only usage

#### Scenario: file read uses Node APIs on both hosts

- **GIVEN** a host running the plugin (v1 or v2)
- **WHEN** the plugin reads `package.json` for its version
  or loads directive files
- **THEN** it uses Node `fs`/`path`/`os` APIs that both
  runtimes provide

#### Scenario: fallback keeps the read bound

- **GIVEN** a v2 runtime whose `fs.openSync` rejects the
  `O_NONBLOCK` flag
- **WHEN** the helper reads a config or approvals file larger
  than its bound
- **THEN** the read returns the oversize error value instead of
  the content, matching the v1 outcome

### Requirement: FR-132 Session data sources on v2

On OpenCode v2, per-session data (goal, agent, command,
parentID) MUST come from session events. `ctx.location` is
per-plugin instance, MUST NOT be used as a per-session data
source, and MAY be recorded once at setup for logging and
plugin-load tracking only.

#### Scenario: location is not a session source

- **GIVEN** the v2 adapter running with a sibling session in
  another directory
- **WHEN** the active session's events arrive
- **THEN** goal, agent, command, and parentID come from
  session events, and `ctx.location` never attributes a
  directory to a session

## MODIFIED Requirements

No requirements are modified in this capability.

## REMOVED Requirements

No requirements are removed.
