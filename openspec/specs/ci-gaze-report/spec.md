# ci-gaze-report Specification

## Purpose
CI scores the plugin's code risk with Gaze (CRAP and GazeCRAP)
over the coverage the Bun test run writes, using reading-stone as
the TypeScript analyzer. Both Gaze jobs report only; neither gates
the build.

## Requirements

### Requirement: FR-117 CI hands Bun lcov coverage to Gaze

The CI test job MUST write lcov coverage from its existing
`bun test` run (`--coverage --coverage-reporter=lcov`) to
`coverage/lcov.info` and MUST upload it as an artifact named
`coverage` that keeps the `coverage/` prefix. The upload MUST fail
the job when the file is missing. Coverage MUST NOT add a second
test run, and no coverage threshold MAY fail the test step.

#### Scenario: coverage reaches the Gaze jobs

- **WHEN** the CI test job passes
- **THEN** a `coverage` artifact holds `coverage/lcov.info`

#### Scenario: coverage is not committed

- **WHEN** a contributor runs the tests with coverage locally
- **THEN** `git status` does not list `coverage/`

### Requirement: FR-118 report-only Gaze report

CI MUST run `gaze report ./src/... ./index.ts --analyzer
gaze-analyzer-typescript` on every pull request and push to
`main`, after the test job, over the downloaded `coverage`
artifact. Gaze and reading-stone MUST be installed at pinned
versions (Gaze v2.7.1 or later, reading-stone 0.3.0 or later). The
job MUST fail when `coverage/lcov.info` is missing or empty, or
when the report's average line coverage is 0% or absent, so the
report never shows zero coverage silently. It MUST fail when the
Gaze or reading-stone pins of the two Gaze jobs disagree, and its
actions MUST be pinned by commit SHA. It MUST write the
markdown report to the job summary and upload it as an artifact.
It MUST NOT set thresholds and MUST NOT need a secret.

#### Scenario: pull request report

- **WHEN** a pull request's CI runs
- **THEN** the run summary shows the Gaze report for `src/` and
  `index.ts`
- **AND** `test/`, `scripts/` and `.opencode/` are not scored

#### Scenario: missing coverage

- **GIVEN** the `coverage` artifact has no `coverage/lcov.info`
- **WHEN** the Gaze report job runs
- **THEN** the job fails naming the missing file

#### Scenario: coverage present but unread

- **GIVEN** the analyzer reads no coverage from `coverage/lcov.info`
- **WHEN** the report shows 0% average line coverage
- **THEN** the job fails instead of publishing the scores

### Requirement: FR-119 Gaze AI report

CI MUST call `unbound-force/gaze`'s reusable AI report workflow,
pinned by commit SHA, with the `coverage` artifact, the
`gaze-analyzer-typescript` analyzer, packages
`./src/... ./index.ts`, a setup step that installs the pinned
reading-stone, and the `OPENCODE_CONFIG_CONTENT` secret. It MUST
NOT set thresholds. Without the secret (fork pull requests) the
workflow skips the report and passes.

#### Scenario: same-repository run

- **GIVEN** `OPENCODE_CONFIG_CONTENT` is set
- **WHEN** CI runs on a branch of this repository
- **THEN** the Gaze AI report runs over the same coverage

#### Scenario: fork pull request

- **GIVEN** no secret is available
- **WHEN** CI runs
- **THEN** the AI report job skips its report and succeeds
