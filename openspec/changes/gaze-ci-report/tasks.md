# Tasks

## 1. Spec artifacts (FR-117..FR-119)

- [x] 1.1 proposal.md
- [x] 1.2 specs/ci-gaze-report/spec.md (ADDED FR-117..FR-119)
- [x] 1.3 tasks.md

## 2. Implementation

- [ ] 2.1 `ci.yml` test job: Bun lcov coverage, staged `coverage` artifact (FR-117)
- [ ] 2.2 `.gitignore`: `coverage/` (FR-117)
- [ ] 2.3 `ci.yml` `gaze` job: pinned Gaze and reading-stone, coverage check, summary and artifact (FR-118)
- [ ] 2.4 `ci.yml` `gaze-ai-report` job: reusable workflow by SHA, secret (FR-119)

## 3. Verification

- [ ] 3.1 local: `bun test --coverage --coverage-reporter=lcov`, then `gaze report ./src/... ./index.ts` with reading-stone 0.3.0
- [ ] 3.2 typecheck, `bun test`, `npm run test:node`, `npm run verify:package`
- [ ] 3.3 the pull request's own CI runs all three jobs green

## 4. Docs

- [ ] 4.1 AGENTS.md CI description, CHANGELOG Unreleased
