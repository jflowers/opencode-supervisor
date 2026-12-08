---
topic: security
tier: draft
compiled_at: 2026-12-08T06:00:19Z
compiled_by: dewey-distill-auto
synthesis_model: gpt-6.2-sol
sources:
  - security-20261025T213012-jay-flowers
  - security-20261025T213017-jay-flowers
  - security-20261026T014814-jay-flowers
  - security-20261030T221801-jay-flowers
  - security-20261030T221841-jay-flowers
  - security-20261030T221855-jay-flowers
  - security-20261030T221954-jay-flowers
  - security-20261031T181810-jay-flowers
  - security-20261031T210504-jay-flowers
---

# security

## Path guards: test coverage before relying on a block

A blocking rule needs its own input-coverage analysis: list the inputs it must catch and verify that the extractor surfaces them before testing the matcher [security-20261025T213012-jay-flowers]. In opencode-supervisor, FR-028 reused `extractArgPaths`, an advisory extractor whose eight-extension allowlist omitted common secret-file extensions and extensionless files; tests using TypeScript paths missed the gap in the advertised no-secrets rule [security-20261025T213012-jay-flowers].

Match paths according to the case semantics of the filesystem being protected, normalizing both the rule and the candidate on case-insensitive filesystems [security-20261025T213017-jay-flowers]. This matters especially when the agent can read the directive in its memo: visibility exposes any mismatch between the guard’s comparison and the filesystem’s resolution [security-20261025T213017-jay-flowers].

Treat extracted tokens as partial evidence, not as a complete description of the files a tool can reach [security-20261026T014814-jay-flowers, security-20261030T221841-jay-flowers, security-20261030T221954-jay-flowers]. For protected filenames, normalize dot segments before comparison, prefer basename equality to matching a fixed directory suffix, and supplement extraction with a case-insensitive scan of raw arguments for the literal filename [security-20261026T014814-jay-flowers, security-20261030T221841-jay-flowers]. The raw scan helps with bare filenames but does not resolve shell expansion: an extractor can split a glob into fragments, leaving neither the extracted tokens nor the raw text with the protected literal [security-20261030T221954-jay-flowers]. Make protected-segment matching wildcard-aware or conservatively block patterns that could reach protected state, and test relative paths after directory changes, traversal, quoting, variable indirection, and glob spellings [security-20261030T221841-jay-flowers, security-20261030T221954-jay-flowers].

## Preserve coverage when reducing false positives

Separating operational arguments from prose prevents a mention in edit content from being mistaken for a file operation, but a fixed allowlist of operational keys can silently drop protection for custom or MCP tools [security-20261030T221855-jay-flowers]. In FR-061, narrowing the non-shell scan removed coverage previously provided by the key-agnostic `approvals.json` check, while the README still described the block without qualification [security-20261030T221855-jay-flowers]. Prefer excluding known content keys over requiring known path keys, rerun the previous guard’s regression corpus against the narrower scan, and update the documentation in the same change [security-20261030T221855-jay-flowers]. Add the full set of path-coverage checks when introducing each protected file, rather than assuming a mitigation for one file automatically applies to the next [security-20261030T221841-jay-flowers].

## Keep the supervision control plane outside agent-writable state

Classify protected files by when they take effect, not just where they live: `approvals.json` is read on each gated call, so runtime tampering can affect the next decision, unlike changes to directives loaded at startup [security-20261026T014814-jay-flowers]. Startup-only state still matters: opencode-supervisor 2.5.0 accepted project-local settings that could weaken enforcement or select an auditor that failed open, with the change taking effect on the next plugin start [security-20261030T221801-jay-flowers].

Inventory every configuration tier the supervised agent can write, and reserve enforcement-disabling settings for engineer-trusted tiers such as environment variables or user-global configuration outside the project [security-20261030T221801-jay-flowers]. Log successfully applied security settings at startup so unexpected overrides are visible, and check any claim that configuration cannot bypass enforcement against the actual settings the plugin accepts [security-20261030T221801-jay-flowers].

## Bound both fail-open decisions and matcher cost

Give fail-open timeouts a per-session budget whenever the supervised party can create the condition that triggers the wait [security-20261031T181810-jay-flowers]. In FR-067, agent-generated activity could keep audits pending, turning a bounded wait into repeated allow-after-timeout decisions for an entire session [security-20261031T181810-jay-flowers]. Log each timeout outcome; once the fail-open budget is exhausted, block and tell the caller that the audit is still unsettled [security-20261031T181810-jay-flowers].

Bound synchronous matching separately: a promise-based timeout cannot fire while a backtracking regex monopolizes the plugin’s event loop, and a shared process can stall across sessions [security-20261031T210504-jay-flowers]. In the FR-066 trace check, both the glob pattern and the trace token could be agent-authored, so review the cost of matching adversarial inputs on both sides [security-20261031T210504-jay-flowers]. Enforce wildcard-count and token-length limits inside the shared glob compiler so all callers inherit them, route over-limit trace inputs through the concrete substring path, and regression-test that a worst-case pattern/token pair returns a bounded verdict [security-20261031T210504-jay-flowers].
