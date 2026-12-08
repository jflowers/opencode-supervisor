---
topic: opencode-supervisor
tier: draft
compiled_at: 2026-12-08T05:59:30Z
compiled_by: dewey-distill-auto
synthesis_model: gpt-6.2-sol
sources:
  - opencode-supervisor-20261026T014815-jay-flowers
  - opencode-supervisor-20261030T221728-jay-flowers
  - opencode-supervisor-20261030T221729-jay-flowers
  - opencode-supervisor-20261030T221955-jay-flowers
  - opencode-supervisor-20261115T051555-jay-flowers
---

# opencode-supervisor

## Review fixes and shared policy helpers

When a review fix changes a copy-pasted expression, grep for sibling copies before landing it [opencode-supervisor-20261026T014815-jay-flowers]. In directive-gates round 2, a fix corrected the trailing-slash basename fallback in two copies in `src/gates.ts` but introduced a third spelling in `index.ts` with different fallback semantics, shipping two behaviors for the same edge case [opencode-supervisor-20261026T014815-jay-flowers]. Extract a single shared `policyBasename` helper as part of the fix so the copies cannot drift [opencode-supervisor-20261026T014815-jay-flowers].

## Isolating config-tier tests

At construction time, `plugin.server()` reads the global tier from `opencode/supervisor/config.json` under `XDG_CONFIG_HOME`, falling back to `~/.config` when the variable is unset [opencode-supervisor-20261030T221955-jay-flowers]. A developer’s real global config can inject `auditorModel` or `memoLimits` into hook-layer tests and make precedence assertions machine-dependent because the global file outranks the derived tier [opencode-supervisor-20261030T221955-jay-flowers].

For tests that call `plugin.server()` or `resolveHookConfig()` with file tiers in play, save the old `XDG_CONFIG_HOME` value, create an empty temporary directory with `mkdtemp`, and point the variable at it before resolving config [opencode-supervisor-20261030T221728-jay-flowers]. In `finally`, restore the prior environment state and remove the directory with `rmSync` [opencode-supervisor-20261030T221728-jay-flowers]. The six `withClean*Env` helpers follow this pattern; keep the isolation in new hook-layer test files or use the shared helper once it is extracted into `test/mocks.ts` [opencode-supervisor-20261030T221728-jay-flowers].

## Protecting the global config path

Protection of `~/.config/opencode/supervisor/config.json` relies on an implicit coupling: `normalizePathToken` folds leading dots (`.config` becomes `config`), and `checkProtectedState` in `src/tool-guard.ts` matches the guarded segment run `opencode/supervisor/config.json` in the normalized path [opencode-supervisor-20261030T221729-jay-flowers]. Changing either the path layout in `globalSupervisorConfigPath` in `index.ts` or the dot-folding rule can silently leave the global tier unprotected, so rerun the protected-state tests in `test/gates.test.ts` after touching either [opencode-supervisor-20261030T221729-jay-flowers].

## Keeping idle hooks cheap

If an idle or session-lifecycle hook only needs the last message, use the OpenCode SDK’s bounded `session.messages({ query: { limit } })` call rather than fetching the full transcript [opencode-supervisor-20261115T051555-jay-flowers]. The full `/session/{id}/message` response includes every message and part, even large tool outputs, so fetching it on each idle turn costs O(transcript) per turn and compounds over long sessions [opencode-supervisor-20261115T051555-jay-flowers]. Deduplicate using a value already available before fetching, because both `session.idle` and `session.status` can report idle on the same turn [opencode-supervisor-20261115T051555-jay-flowers].
