# Spec Delta: opencode-compat

Allocation: This change allocates FR-133 through FR-138
to `opencode-compat` from the FR-133..FR-149 reserve
established by the prior dual-runtime change. Sibling
capabilities live in `openspec/specs/*/spec.md`.

## ADDED Requirements

### Requirement: FR-133 v1 terminal app emits no v2 logs

The package loaded in an OpenCode v1 host via the
terminal app MUST NOT emit any log line containing
`v2 adapter:` or `wiring failed`. No v2 degradation
notice, memo section, or console record MUST appear.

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
MUST NOT attempt to wire `ctx` domains, MUST NOT write
logs, MUST NOT change `hostRuntime`, MUST NOT create
degradation records, and MUST NOT interact with
session state. Detection MUST NOT rely solely on
`ctx` truthiness.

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

### Requirement: FR-135 setup() must not duplicate server()

`setup()` MUST NOT invoke `server()` nor perform the
v1 registration path, and `server()` MUST NOT invoke
`setup()`. Setting `hostRuntime` to `v2` and creating
degradation records inside `setup()` MUST only happen
when the host is verified as v2. A module instance
shared between terminal app and server MUST NOT leak
state between them.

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

Full mode and `repair-only` mode on a v1 host
(including the terminal app) MUST keep blocking
behavior: the tool guard, external-access gate, and
protected-state check MUST block disallowed calls.
Repair of malformed tool arguments MUST still occur.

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

### Requirement: FR-138 v1 terminal CI gate

CI MUST include a check that starts an OpenCode v1
terminal binary (`1.19.0` or newer `1.x` terminal
shape), loads the built package via the
`opencode.json` plugin entry, and asserts the load
produces no `v2 adapter` log lines. The check MUST
fail when such a line appears.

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

## MODIFIED Requirements

No requirements are modified in this capability.

## REMOVED Requirements

No requirements are removed.
