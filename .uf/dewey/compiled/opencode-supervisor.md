---
topic: opencode-supervisor
tier: draft
compiled_at: 2026-12-29T14:57:20Z
compiled_by: dewey-distill-auto
synthesis_model: gpt-6.2-sol
sources:
  - opencode-supervisor-20261026T014815-jay-flowers
  - opencode-supervisor-20261030T221728-jay-flowers
  - opencode-supervisor-20261030T221729-jay-flowers
  - opencode-supervisor-20261030T221955-jay-flowers
  - opencode-supervisor-20261115T051555-jay-flowers
  - documentation-completeness-20261026T000534-jay-flowers
  - resilience-20261030T221857-jay-flowers
  - supervisor-governance-20261030T221733-jay-flowers
  - typescript-20261031T210517-jay-flowers
---

# opencode-supervisor

## Review fixes and shared policy helpers

When a review fix changes a copy-pasted expression, grep for sibling copies before landing it [opencode-supervisor-20261026T014815-jay-flowers]. In directive-gates round 2, a fix corrected the trailing-slash basename fallback in two copies in `src/gates.ts` but introduced a third spelling in `index.ts` with different fallback semantics, shipping two behaviors for the same edge case [opencode-supervisor-20261026T014815-jay-flowers]. Extract a single shared `policyBasename` helper as part of the fix so the copies cannot drift [opencode-supervisor-20261026T014815-jay-flowers].

## Documenting configuration changes

When extending a configuration precedence chain, update every canonical list of configuration knobs, not just the prose that introduces them [documentation-completeness-20261026T000534-jay-flowers]. In opencode-supervisor 2.3.0, `OPENCODE_SUPERVISOR_MEMO_MAX_REPORTS` and `OPENCODE_SUPERVISOR_MAX_ON_DEMAND_AUDITS` appeared in the README §7.4 prose but were missing from the configuration table and export example because the completed docs sweep had verified only the test-command lists [documentation-completeness-20261026T000534-jay-flowers]. Name every surface explicitly in the docs sweep’s verification criteria: the configuration table, export block, `AGENTS.md` commands, `package.json` scripts, and README test commands [documentation-completeness-20261026T000534-jay-flowers].

## Isolating config-tier tests

At construction time, `plugin.server()` reads the global tier from `opencode/supervisor/config.json` under `XDG_CONFIG_HOME`, falling back to `~/.config` when the variable is unset [opencode-supervisor-20261030T221955-jay-flowers]. A developer’s real global config can inject `auditorModel` or `memoLimits` into hook-layer tests and make precedence assertions machine-dependent because the global file outranks the derived tier [opencode-supervisor-20261030T221955-jay-flowers].

For tests that call `plugin.server()` or `resolveHookConfig()` with file tiers in play, save the old `XDG_CONFIG_HOME` value, create an empty temporary directory with `mkdtemp`, and point the variable at it before resolving config [opencode-supervisor-20261030T221728-jay-flowers]. In `finally`, restore the prior environment state and remove the directory with `rmSync` [opencode-supervisor-20261030T221728-jay-flowers]. The six `withClean*Env` helpers follow this pattern; keep the isolation in new hook-layer test files or use the shared helper once it is extracted into `test/mocks.ts` [opencode-supervisor-20261030T221728-jay-flowers].

## Validating derived-tier fallbacks

Nullish coalescing (`??`) treats an empty string as present, so `small_model ?? model` let a host config with `"small_model": ""` suppress a valid `model` fallback [resilience-20261030T221857-jay-flowers]. The later trim check rejected the selected value, but the lookup was still memoized as resolved, leaving the LLM audit tier disabled despite the available `model` [resilience-20261030T221857-jay-flowers]. Validate each candidate before selecting it, treating empty and whitespace-only strings as unset, and do not memoize the chain as resolved when the selected value fails validation [resilience-20261030T221857-jay-flowers].

## Protecting the global config path

Protection of `~/.config/opencode/supervisor/config.json` relies on an implicit coupling: `normalizePathToken` folds leading dots (`.config` becomes `config`), and `checkProtectedState` in `src/tool-guard.ts` matches the guarded segment run `opencode/supervisor/config.json` in the normalized path [opencode-supervisor-20261030T221729-jay-flowers]. Changing either the path layout in `globalSupervisorConfigPath` in `index.ts` or the dot-folding rule can silently leave the global tier unprotected, so rerun the protected-state tests in `test/gates.test.ts` after touching either [opencode-supervisor-20261030T221729-jay-flowers].

Project-writable supervisor configuration crosses a trust boundary: a supervised agent that can change guard toggles or the auditor model can weaken its own supervision across restarts [supervisor-governance-20261030T221733-jay-flowers]. In opencode-supervisor 2.5.0, FR-061 in `openspec/changes/fix-supervisor-logging` extended the engineer-authored-state guard from the `approvals.json` precedent to the new config files and the directives directory [supervisor-governance-20261030T221733-jay-flowers]. Pair lexical path-token normalization, which collapses traversal and folds leading dots, with a scan of the raw Bash command string so the guard also covers slash-free `cd` and glob spellings [supervisor-governance-20261030T221733-jay-flowers]. Exclude only write/edit content keys from the scan: content is data, while unknown and custom argument keys must remain covered so the guard fails closed [supervisor-governance-20261030T221733-jay-flowers]. Report guard toggles and contributing config tiers in the identity log line so a changed setting is visible in the server log [supervisor-governance-20261030T221733-jay-flowers].

## Keeping path-token matching stateless

A module-level regex with the `g` flag shares mutable `lastIndex` state: `.test` advances it, and `matchAll` copies it as the iterator’s starting offset [typescript-20261031T210517-jay-flowers]. In opencode-supervisor, the stripper’s `hasPathToken` probe advanced that cursor, causing the guard’s next `extractPathTokens` call to skip leading tokens [typescript-20261031T210517-jay-flowers]. In `src/path-tokens.ts`, keep only the pattern source at module scope and compile a fresh `new RegExp(SOURCE, 'g')` per call, or use a non-global regex for `.test`, so interleaved consumers cannot shift one another’s starting offsets [typescript-20261031T210517-jay-flowers].

## Keeping idle hooks cheap

If an idle or session-lifecycle hook only needs the last message, use the OpenCode SDK’s bounded `session.messages({ query: { limit } })` call rather than fetching the full transcript [opencode-supervisor-20261115T051555-jay-flowers]. The full `/session/{id}/message` response includes every message and part, even large tool outputs, so fetching it on each idle turn costs O(transcript) per turn and compounds over long sessions [opencode-supervisor-20261115T051555-jay-flowers]. Deduplicate using a value already available before fetching, because both `session.idle` and `session.status` can report idle on the same turn [opencode-supervisor-20261115T051555-jay-flowers].
