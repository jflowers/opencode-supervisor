---
topic: opencode-plugin-hook-layer
tier: draft
compiled_at: 2026-12-08T05:59:04Z
compiled_by: dewey-distill-auto
synthesis_model: gpt-6.2-sol
sources:
  - opencode-plugin-hook-layer-20261023T131952-jay-flowers
  - opencode-plugin-hook-layer-20261023T164932-jay-flowers
  - opencode-plugin-hook-layer-20261023T164941-jay-flowers
  - opencode-plugin-hook-layer-20261023T164942-jay-flowers
  - opencode-plugin-hook-layer-20261023T164944-jay-flowers
  - opencode-plugin-hook-layer-20261023T172451-jay-flowers
  - opencode-plugin-hook-layer-20261023T172457-jay-flowers
  - opencode-plugin-hook-layer-20261023T172459-jay-flowers
  - opencode-plugin-hook-layer-20261023T172505-jay-flowers
---

# opencode-plugin-hook-layer

## TypeScript and SDK compatibility

`resolveAuditorConfig` returns `AuditConfig`, so extended fields such as `HookConfig.memoLimits` survive the runtime spread but are invisible to TypeScript through the returned value; use the `pluginConfig` defaults object directly for extended-field fallbacks. [opencode-plugin-hook-layer-20261023T131952-jay-flowers]

`@opencode-ai/plugin` does not re-export SDK types such as `Event`, `Part`, and `ReasoningPart`; follow the convention in `.opencode/lib/agent-executor.ts` and derive them from `Parameters<NonNullable<Hooks['event']>>` and `Parameters<PluginInput['client']['session']['prompt']>[0]` rather than importing `@opencode-ai/sdk` directly. [opencode-plugin-hook-layer-20261023T131952-jay-flowers] The SDK prompt-body type omits the runtime `variant` field; use `NonNullable<PromptOptions['body']> & { variant?: string }`. [opencode-plugin-hook-layer-20261023T131952-jay-flowers]

The repository has no `tsconfig`, so verify type soundness with a temporary config whose `typeRoots` points at the repository’s `node_modules/@types` and whose `types` is `['node']`; `bunx tsc` can resolve from the global cache without changing `bun.lock`. [opencode-plugin-hook-layer-20261023T131952-jay-flowers]

## Configuration precedence must be reachable

The README and FR-004 describe session plugin config → environment → defaults, but registered hooks receive only `sessionID` and call `resolveHookConfig()` without a session, so only environment values and defaults take effect at runtime. [opencode-plugin-hook-layer-20261023T164932-jay-flowers, opencode-plugin-hook-layer-20261023T164944-jay-flowers] Unit tests that pass a session directly to the resolver do not establish that users can reach that tier. [opencode-plugin-hook-layer-20261023T164932-jay-flowers, opencode-plugin-hook-layer-20261023T164944-jay-flowers] Trace each documented tier to a live call site; deliberately capture per-session config through a path such as `chat.params`, or remove or explicitly caveat the unsupported tier. [opencode-plugin-hook-layer-20261023T164932-jay-flowers, opencode-plugin-hook-layer-20261023T164944-jay-flowers]

## Isolate and clean up auditor sessions

In OpenCode 1.19.x, the plugin host dispatches every bus event in the plugin’s directory to its hooks, so an auditor session created with the same `query: { directory }` sends its reasoning parts back through the plugin’s `event` hook. [opencode-plugin-hook-layer-20261023T172451-jay-flowers] With a reasoning-emitting auditor model such as the README’s `o3-mini` example, the plugin can audit its own auditor, recursively create side sessions, accumulate one `Map` entry per audit, and send spurious critiques or aborts to those sessions. [opencode-plugin-hook-layer-20261023T172451-jay-flowers] Record every plugin-created session ID as soon as creation returns it, and short-circuit all hooks for those IDs. [opencode-plugin-hook-layer-20261023T172451-jay-flowers] Mocked-client unit tests and a live smoke test that exercised only the auditor’s fail-open path missed this recursion. [opencode-plugin-hook-layer-20261023T172451-jay-flowers]

In `createInvokeModel`, deletion ran only after successful response-text extraction, so a prompt transport rejection, an in-band message error, or an empty response left the auditor session in the database. [opencode-plugin-hook-layer-20261023T172459-jay-flowers] With an unauthenticated auditor model, the live smoke test ran in the intended fail-open mode, where this failure path could leak one session per audit. [opencode-plugin-hook-layer-20261023T172459-jay-flowers] Put best-effort cleanup in `try/finally` for resources allocated before a guarded call, including side sessions, temporary files, and spawned processes. [opencode-plugin-hook-layer-20261023T172459-jay-flowers]

## Bound every intervention channel

`maxRegenerations` capped critique deliveries through `promptAsync`, but not severe interrupts through `session.abort`; the abort could fire even after the delivery budget was exhausted. [opencode-plugin-hook-layer-20261023T164941-jay-flowers] The live smoke test exposed the result when a session re-quoted a reward-hacking marker from history: subsequent turns were repeatedly aborted without a corrective critique or a configuration kill switch. [opencode-plugin-hook-layer-20261023T164941-jay-flowers] Give independently firing intervention channels their own budgets, an exemption for quoted history, or a documented operator escape hatch. [opencode-plugin-hook-layer-20261023T164941-jay-flowers]

In `createCritiqueDelivery`, the severe path awaited `session.abort` between checking `maxRegenerations` and incrementing `critiqueCount`, so concurrent findings from the fire-and-forget event hook could both pass the check, abort, and deliver; only the minor path reserved its slot without an intervening await. [opencode-plugin-hook-layer-20261023T172457-jay-flowers, opencode-plugin-hook-layer-20261023T172505-jay-flowers] Make the check and reservation one synchronous step before any side effects, and explicitly decide whether an abort that already fired consumes the slot if the follow-up delivery fails. [opencode-plugin-hook-layer-20261023T172457-jay-flowers, opencode-plugin-hook-layer-20261023T172505-jay-flowers] Test the reservation invariant under concurrency on every severity path, not just the minor path. [opencode-plugin-hook-layer-20261023T172457-jay-flowers, opencode-plugin-hook-layer-20261023T172505-jay-flowers]

## Verify delivery at the model

Appending content to `output.system` satisfied the hook contract, and runtime source inspection and AI SDK request capture confirmed that the content left OpenCode, but the model still did not receive it as intended. [opencode-plugin-hook-layer-20261023T164942-jay-flowers] Both tested providers, enmaas and OpenRouter, dropped the secondary system content; an independent control plugin using the same slot reproduced the behavior. [opencode-plugin-hook-layer-20261023T164942-jay-flowers] Use model-level needle tests to verify delivery rather than stopping at request capture, and document environment-blocked features in the user-facing Current Limitations section, not just in specs. [opencode-plugin-hook-layer-20261023T164942-jay-flowers]
