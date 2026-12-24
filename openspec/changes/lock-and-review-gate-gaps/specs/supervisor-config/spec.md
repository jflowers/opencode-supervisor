# supervisor-config

## ADDED Requirements

### Requirement: FR-120 The lock covers settings that weaken a guard

When the global config file sets `lockGuards: true`, no other tier SHALL
be able to raise `maxTimeoutFailOpens` or `maxCoveredTimeoutFailOpens`
above the global file's value (or the default when it sets none), or to
select `stripMode: "strict"`. Such a value SHALL be ignored with a
warning naming its source, and the next tier SHALL apply. Lower caps and
other strip modes SHALL still apply.

#### Scenario: a project cannot raise a fail-open cap

- **GIVEN** a global file with `lockGuards: true` and no caps
- **AND** a project file with `maxTimeoutFailOpens: 1000000`
- **WHEN** the configuration resolves
- **THEN** `maxTimeoutFailOpens` is 3 and a warning names the project
  file

#### Scenario: a project can lower a fail-open cap

- **GIVEN** a global file with `lockGuards: true`
- **AND** a project file with `maxTimeoutFailOpens: 0`
- **WHEN** the configuration resolves
- **THEN** `maxTimeoutFailOpens` is 0 with no warning

#### Scenario: a project cannot empty the trace with strict mode

- **GIVEN** a global file with `lockGuards: true`
- **AND** a project file with `stripMode: "strict"`
- **WHEN** a reasoning step names `src/a.ts` in prose and a tool call
  then writes an unrelated path
- **THEN** the trace check blocks the call

### Requirement: FR-121 The lock holds a pinned auditor

When the global config file sets both `lockGuards: true` and
`auditorModel`, the `auditorModel` and `auditorVariant` of every other
tier SHALL be ignored with a warning naming the source. When it sets no
`auditorModel`, both SHALL resolve as they do without the lock.

#### Scenario: a pinned auditor model holds

- **GIVEN** a global file with `lockGuards: true` and an `auditorModel`
- **WHEN** the environment or project file names another model
- **THEN** audits use the global file's model and variant

#### Scenario: an unpinned auditor model stays shared

- **GIVEN** a global file with `lockGuards: true` and no `auditorModel`
- **WHEN** the project file names a model
- **THEN** audits use the project's model
