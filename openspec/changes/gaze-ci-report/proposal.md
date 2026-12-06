# Proposal

## Why

CI checks types, tests, and the package, but nothing reports how
risky the code is. Gaze scores CRAP (complexity against line
coverage) and GazeCRAP (complexity against contract coverage: how
much of a function's observable behavior the tests assert). Gaze
reads TypeScript through an external analyzer,
`gaze-analyzer-typescript` from the `reading-stone` npm package.

Until reading-stone 0.3.0 the analyzer read only Istanbul JSON, which
Bun cannot write, so a Gaze run here needed a second, c8-instrumented
test pass under Node. reading-stone 0.3.0 (spec 006) also reads
`coverage/lcov.info`, which `bun test` writes directly. A local
trial on this repository with Gaze v2.7.1 and reading-stone 0.3.0
over Bun's lcov scored 306 functions and mapped 561 tests.

## What Changes

- FR-117 (new): the CI test job writes Bun lcov coverage from the
  existing `bun test` run and hands it to the Gaze jobs as a
  `coverage` artifact.
- FR-118 (new): a report-only `gaze report` job runs on every pull
  request and push to `main` over `./src/... ./index.ts`, with pinned
  Gaze and reading-stone versions, and publishes the report to the
  job summary and as an artifact. It needs no secret.
- FR-119 (new): Gaze's reusable AI report workflow runs over the
  same coverage and analyzer, with the `OPENCODE_CONFIG_CONTENT`
  repository secret. Without the secret it skips and passes.
- `coverage/` joins `.gitignore`.

Neither Gaze job gates the build: no thresholds are set, and `CI`'s
existing `check` job stays the only check whose failure means a bad
change. Gates may follow once the scores are known and stable.

Considered and not done:

- c8 over `node --test` for Istanbul JSON. It adds a dependency
  and a second test run; lcov from Bun needs neither.
- Analyzing `./...`. It pulls in `test/`, `scripts/`, and the
  scaffolded `.opencode/` code, which are not the plugin.

## Capabilities

### New Capabilities

- `ci-gaze-report`: FR-117..FR-119.

## Impact

- CI: `.github/workflows/ci.yml` (coverage flags on the Bun test
  step, artifact upload, two new jobs). `publish.yml` is unchanged:
  its checks still run the same commands, and the Gaze jobs are
  reports, not checks.
- Repo: `.gitignore`.
- Docs: AGENTS.md (CI description), CHANGELOG Unreleased.
- No source or test changes.
