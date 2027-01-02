# Spec Delta: opencode-compat

Allocation: This change allocates FR-133 through FR-138
to `opencode-compat` from the FR-133..FR-149 reserve
established by the prior dual-runtime change. Sibling
capabilities live in `openspec/specs/*/spec.md`.

## ADDED Requirements

### Requirement: FR-133 v1 terminal app emits no v2 logs

The package loaded in an OpenCode v1 host via the
terminal app MUST NOT emit any log line containing
`v2 adapter:`. No v2 degradation notice, memo
section, or console record MUST appear. The ban
covers only v2-adapter-originated lines; it MUST NOT
suppress v1-side failure diagnostics.

#### Scenario: v1 terminal app is quiet

- **GIVEN** the package installed in OpenCode v1
  `1.19.0` loaded through the `opencode` terminal
  binary with `opencode.json` plugin entry
- **WHEN** the host starts and loads the plugin
- **THEN** no log line contains `v2 adapter` and no
  v2 degradation record is created

#### Scenario: opencode serve is quiet on v1

- **GIVEN** the same package on the same v1 host
  via `opencode serve`
- **WHEN** the host loads the plugin
- **THEN** no v2 log line appears

### Requirement: FR-134 setup() no-ops on v1 hosts

When `setup(ctx)` is invoked by a host that is not a
real OpenCode v2 host, it MUST do nothing observable:
MUST NOT attempt to wire `ctx` domains, MUST NOT
write logs, MUST NOT change `hostRuntime`, MUST NOT
create degradation records, and MUST NOT interact
with session state. The host is verified as v2 only
when `ctx` is a non-null object whose v2 host
identity domains are well-formed: `ctx.location` is
a non-null object whose `directory` is a string, and
`ctx.app` is present. The registration domains
(`ctx.event.subscribe`, `ctx.tool.hook`,
`ctx.tool.transform`, `ctx.session.hook`) MUST NOT
gate verification: on a verified host, a missing or
throwing registration domain is a wiring failure
reported under FR-124 and FR-136, never a reason to
no-op. Detection MUST NOT rely solely on `ctx`
truthiness. The verification itself MUST be
exception-safe: any error thrown while reading `ctx`
MUST be treated as not-v2, and no exception may
escape `setup()` on the unverified path.

#### Scenario: non-v2 ctx does not wire

- **GIVEN** a v1 host that calls `setup()` with a
  `ctx`-like object (or undefined)
- **WHEN** `setup()` runs
- **THEN** no `ctx.*` hooks are registered and
  `hostRuntime` remains `v1`

#### Scenario: repeated setup() is harmless

- **GIVEN** a v1 host where `setup()` has already
  no-oped
- **WHEN** `setup()` is called again
- **THEN** the result is identical and no state
  changes

#### Scenario: hostile ctx does not crash setup()

- **GIVEN** a host that calls `setup()` with a `ctx`
  whose property access throws
- **WHEN** `setup()` runs
- **THEN** no exception escapes, nothing is wired,
  and no state changes

### Requirement: FR-135 setup() must not duplicate server()

On the unverified path `setup()` MUST NOT invoke
`server()` nor perform the v1 registration path, and
`server()` MUST NOT invoke `setup()`. On a verified
v2 host `setup()` MAY reuse `server()` through the
v2 facade (`startV2Server`) to build the v1 hooks it
adapts. Setting `hostRuntime` to `v2` and creating
degradation records inside `setup()` MUST only
happen when the host is verified as v2. A module
instance shared between terminal app and server
MUST NOT leak state between them.

#### Scenario: v1 server() still works after setup no-op

- **GIVEN** a v1 host where `setup()` no-oped
- **WHEN** `server()` is called
- **THEN** v1 hooks, tools, and transforms register
  normally

#### Scenario: v1-only hostRuntime stays v1

- **GIVEN** a v1 host after `setup()` and `server()`
- **WHEN** inspecting internal host runtime
- **THEN** it is `v1` and no v2 records exist

### Requirement: FR-136 v2 real failures still reported

On a real OpenCode v2 host where `setup(ctx)` wires
and a `ctx` domain is missing or throws, FR-124
reporting MUST still apply: convenience feature
failures fail open with log + memo/console notice;
security wiring (tool guard, external-access gate,
protected-state check) MUST attempt all registration
paths and, if none succeed, record an
eviction-protected inactive-guard notice plus a log
line.

#### Scenario: v2 missing domain is reported

- **GIVEN** a real v2 host whose `ctx` lacks a
  domain the adapter wires
- **WHEN** `setup(ctx)` runs
- **THEN** the error is logged, only that feature is
  disabled, and the degradation is surfaced

#### Scenario: v2 security wiring failure is durable

- **GIVEN** a real v2 host where no registration path
  for a security hook exists
- **WHEN** `setup(ctx)` runs
- **THEN** the agent console holds an
  eviction-protected inactive-guard record and a log
  line names the guard

### Requirement: FR-137 v1 guards remain active

Full mode on a v1 host (including the terminal app)
MUST keep blocking behavior: the tool guard,
external-access gate, and protected-state check MUST
block disallowed calls. In `repair-only` mode,
repair of malformed tool arguments MUST still occur;
guard features apply in `repair-only` mode only
wherever their own capability specs apply them in
that mode, and this change MUST NOT alter the
established `repair-only` contract.

#### Scenario: tool guard blocks on v1 terminal

- **GIVEN** a v1 terminal host in full mode
- **WHEN** a tool call violates the guard
- **THEN** it is blocked

#### Scenario: external-access gate blocks on v1

- **GIVEN** a v1 host with the external-access gate
  enabled
- **WHEN** an external write without a grant is
  attempted
- **THEN** it is blocked

#### Scenario: repair-only still repairs on v1

- **GIVEN** a v1 host in `repair-only` mode
- **WHEN** a tool call carries malformed args in
  repair scope
- **THEN** the args are repaired before execution

#### Scenario: guards block on the real v1 binary

- **GIVEN** the v1 CI leg (FR-138) running against
  the built package in full mode
- **WHEN** the exercised tool calls violate the tool
  guard, the external-access gate, or the
  protected-state check
- **THEN** each blocks, and `repair-only` mode still
  repairs malformed arguments

### Requirement: FR-138 v1 terminal CI gate

CI MUST include a job that installs a pinned
OpenCode v1 terminal binary (`1.19.0` or newer `1.x`
terminal shape) from official OpenCode release
channels, constructing the download URL from the
pinned version; a binary fetched from any other URL
MUST fail verification even when its bytes match the
pinned SHA256 digest. The job verifies the download
against that pinned digest before use, loads the
built package via the `opencode.json` plugin entry,
starts the terminal app, and asserts the load
produces no `v2 adapter` log lines. A fetch that
fails — network error, partial download, or any
other I/O failure — MUST fail the leg rather than
skip it, so a pull request cannot merge without v1
verification. The job also
exercises the v1 guard behavior of FR-137 on the
real binary: a tool-guard block, an external-access
gate block, a protected-state check block in full
mode, and argument repair in `repair-only` mode. The
job MUST fail when the digest does not match, when
any captured log contains `v2 adapter`, or when an
exercised guard fails to block. The job MUST follow
the repository's CI conventions: actions pinned to
full commit SHAs, minimal job permissions, and no
secrets echoed into logs. The job MUST be part
of the repository's required-check aggregation (the
`check` job), so a pull request cannot merge while
the v1 terminal gate fails.

#### Scenario: v1 terminal gate passes when quiet

- **GIVEN** a build that no longer emits v2 lines on
  v1
- **WHEN** the gate runs
- **THEN** it passes

#### Scenario: v1 terminal gate fails on noise

- **GIVEN** a build that emits a `v2 adapter`
  wiring line on v1
- **WHEN** the gate runs
- **THEN** the gate fails

#### Scenario: v1 digest mismatch fails the leg

- **GIVEN** a v1 binary download whose SHA256 does
  not match the pinned digest
- **WHEN** the v1 CI leg runs
- **THEN** the leg fails before the binary is used

#### Scenario: v1 fetch failure fails the leg

- **GIVEN** a v1 binary download that fails or
  arrives incomplete
- **WHEN** the v1 CI leg runs
- **THEN** the leg fails rather than skipping

#### Scenario: off-channel v1 binary fails the leg

- **GIVEN** a v1 binary fetched from a URL not
  constructed from the pinned version's official
  release channel
- **WHEN** the v1 CI leg runs
- **THEN** the leg fails before the binary is used,
  even when the downloaded bytes match the pinned
  digest

#### Scenario: v1 guard failure fails the leg

- **GIVEN** a build where an exercised v1 guard
  fails to block
- **WHEN** the v1 CI leg runs
- **THEN** the leg fails

#### Scenario: v1 leg gates the required check

- **GIVEN** a pull request where the v1 terminal leg
  fails
- **WHEN** the required `check` job concludes
- **THEN** it fails

## MODIFIED Requirements

No requirements are modified in this capability.

## REMOVED Requirements

No requirements are removed.
