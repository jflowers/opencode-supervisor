# Spec Delta: external-access

Allocation: This change modifies FR-082, FR-088, and FR-089 in
`external-access` and allocates no new FR numbers here.
Sibling capabilities live in `openspec/specs/*/spec.md`.

## MODIFIED Requirements

### Requirement: FR-082 External-access gate

When `externalAccess.enabled` is true, a write-class call that
names an external path with no covering grant SHALL be blocked
with a reason naming the path, the access class, the
`request_access` remedy, and the grants-file remedy, regardless
of whether the host (OpenCode v2) would otherwise allow
external paths by default. A read-class call SHALL pass under
`readPolicy: "allow"` and SHALL be gated like a write under
`readPolicy: "gate"`. The gate SHALL run after the
protected-state check (FR-061), before approve gates, and
before the host's own permission decision (OpenCode v2
`external_directory`); a host setting that would allow the
path MUST NOT bypass the supervisor's gate. It SHALL NOT
apply to the plugin's own console tools. On v2 the
gate remains opt-in; with `enabled: false` no external path
SHALL be gated, even though the host permits it.

#### Scenario: Blocked external write

- **GIVEN** external access enabled and no grants
- **WHEN** a `write` call targets `/data/shared/out.json`
- **THEN** it is blocked and the reason names
  `/data/shared/out.json`, `write`, `request_access`, and
  `.opencode/supervisor/external-access.json`

#### Scenario: External read passes by default

- **GIVEN** external access enabled and no grants
- **WHEN** a `read` call targets `/data/shared/in.json`
- **THEN** it is not blocked by the external-access gate

#### Scenario: Strict read policy

- **GIVEN** `readPolicy: "gate"` and no grants
- **WHEN** a `read` call targets `/data/shared/in.json`
- **THEN** it is blocked

#### Scenario: Internal calls are untouched

- **GIVEN** external access enabled
- **WHEN** a `write` call targets `src/a.ts`
- **THEN** it is not blocked by the external-access gate

#### Scenario: v2 host would allow but gate still blocks

- **GIVEN** external access enabled on an OpenCode v2 host
  (core allows external paths) and no grant for
  `/data/shared/out.json`
- **WHEN** a `write` call targets that path
- **THEN** it is blocked by the supervisor gate

#### Scenario: v2 with gate off leaves host behavior

- **GIVEN** `externalAccess.enabled: false` on a v2 host
- **WHEN** a `write` call targets `/data/shared/out.json`
- **THEN** it is not blocked by the supervisor gate

Previously: When `externalAccess.enabled` is true, a
write-class call that names an external path with no covering
grant SHALL be blocked with a reason naming the path, the
access class, the `request_access` remedy, and the grants-file
remedy. A read-class call SHALL pass under `readPolicy:
"allow"` and SHALL be gated like a write under `readPolicy:
"gate"`. The gate SHALL run after the protected-state check
(FR-061) and before approve gates, and SHALL NOT apply to the
plugin's own console tools.

### Requirement: FR-088 Configuration and guard lock

`externalAccess.enabled` (default `false`) and
`externalAccess.readPolicy` (default `"allow"`) SHALL resolve
through session config, `OPENCODE_SUPERVISOR_EXTERNAL_ACCESS`
and `OPENCODE_SUPERVISOR_EXTERNAL_ACCESS_READ_POLICY`, the
project file, plugin options, and the global file, in that
order, on both OpenCode v1 and v2 hosts. A wrong-typed value
SHALL reject the file tier. When the global file sets
`lockGuards: true`, `enabled: false` and `readPolicy: "allow"`
from every other tier SHALL be ignored, with a warning for the
bootstrap tiers.

#### Scenario: The project cannot turn off a locked gate

- **GIVEN** a global file with `lockGuards: true` and
  `externalAccess.enabled: true`
- **AND** a project file with `externalAccess.enabled: false`
- **WHEN** an uncovered external write is attempted
- **THEN** it is blocked

Previously: `externalAccess.enabled` (default `false`) and
`externalAccess.readPolicy` (default `"allow"`) SHALL resolve
through session config,
`OPENCODE_SUPERVISOR_EXTERNAL_ACCESS` and
`OPENCODE_SUPERVISOR_EXTERNAL_ACCESS_READ_POLICY`, the project
file, plugin options, and the global file, in that order. A
wrong-typed value SHALL reject the file tier. When the global
file sets `lockGuards: true`, `enabled: false` and `readPolicy:
"allow"` from every other tier SHALL be ignored, with a warning
for the bootstrap tiers.

### Requirement: FR-089 Default off

With `externalAccess.enabled` false, the supervisor SHALL NOT
register `request_access`, gate external paths, read the grants
file, observe `question` calls, or render the memo section, on
either OpenCode v1 or v2 hosts. In `mode: "repair-only"` none
of it SHALL run.

#### Scenario: Existing users see no change

- **GIVEN** no `externalAccess` configuration
- **WHEN** a `write` call targets `/etc/hosts` with an empty
  verified trace
- **THEN** it is not blocked and the console has five tools

Previously: With `externalAccess.enabled` false, the supervisor
SHALL NOT register `request_access`, gate external paths, read
the grants file, observe `question` calls, or render the memo
section. In `mode: "repair-only"` none of it SHALL run.

## ADDED Requirements

No new requirements are added to this capability.

## REMOVED Requirements

No requirements are removed.
