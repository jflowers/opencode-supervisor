# Tasks

## 1. Guard lock (FR-120, FR-121)

- [x] 1.1 `src/guard-profiles.ts`: lock baseline and filters for the caps, `strict`, and a pinned auditor
- [x] 1.2 `index.ts`: apply them to session and environment values, and warn on ignored environment values
- [x] 1.3 Tests: unit and hook layer, with and without the lock

## 2. Review gates (FR-122, FR-123)

- [x] 2.1 `src/auditor.ts`: record a peer verdict on trace entries
- [x] 2.2 `src/gates.ts`: open only on those entries, with a reason for the unreviewed case
- [x] 2.3 `index.ts`: record at both audit sites, and say in `request_audit` results that gates stay closed
- [x] 2.4 Tests: failed-open, no model, dropped finding, real pass, trace check unaffected

## 3. Integration

- [x] 3.1 README, CHANGELOG Unreleased
- [x] 3.2 typecheck, `bun test`, `npm run test:node`, `npm run verify:package`, `openspec validate --strict`
