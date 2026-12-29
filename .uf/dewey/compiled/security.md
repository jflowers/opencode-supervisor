---
topic: security
tier: draft
compiled_at: 2026-12-29T14:58:40Z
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
  - architecture-20261025T213019-jay-flowers
  - architecture-20261031T210508-jay-flowers
  - design-accuracy-20261031T210515-jay-flowers
  - efficiency-20261025T213031-jay-flowers
  - path-matching-20261025T213038-jay-flowers
  - path-security-20261030T221812-jay-flowers
  - spec-accuracy-20261023T175129-jay-flowers
  - trusted-config-20261025T213042-jay-flowers
---

# security

## Path guards: test coverage before relying on a block

A blocking rule needs its own input-coverage analysis: list the inputs it must catch and verify that the extractor surfaces them before testing the matcher [security-20261025T213012-jay-flowers]. In opencode-supervisor, FR-028 reused `extractArgPaths`, an advisory extractor whose eight-extension allowlist omitted common secret-file extensions and extensionless files; tests using TypeScript paths missed the gap in the advertised no-secrets rule [security-20261025T213012-jay-flowers].

Share a best-effort extractor only when every consumer can tolerate its omissions: the trace heuristic was acceptable for advisory matching, but its extension allowlist excluded `.env`, `.pem`, `.key`, and extensionless paths from directive enforcement and made the `.env*` acceptance scenario unimplementable [architecture-20261025T213019-jay-flowers]. For each unconditional requirement, check what the implementation actually recognizes, then widen detection to meet the contract or narrow the requirement and README to describe the supported inputs; surface enforcement limits at load time as well [architecture-20261025T213019-jay-flowers, spec-accuracy-20261023T175129-jay-flowers]. In opencode-reasoning-audit, FR-010 promised to check every path against the verified trace, but `FILE_PATH_PATTERN` recognized only eight extensions; TypeScript-only acceptance scenarios passed without testing whether Go, YAML, or Java paths were covered [spec-accuracy-20261023T175129-jay-flowers].

Match paths according to the case semantics of the filesystem being protected, normalizing both the rule and the candidate on case-insensitive filesystems [security-20261025T213017-jay-flowers]. This matters especially when the agent can read the directive in its memo: visibility exposes any mismatch between the guard’s comparison and the filesystem’s resolution [security-20261025T213017-jay-flowers].

Extractor coverage and glob anchoring need separate tests: opencode-supervisor 2.2.0 widened extraction, but its documented `secrets/**` rule still missed captured paths with leading `./`, home-relative paths, and absolute paths, while the basename retry applied only to dotfile globs [path-matching-20261025T213038-jay-flowers]. Normalize candidates before matching, define which suffix-relative forms the guard checks, and document when an unprefixed rule is root-anchored and when a `**/` prefix is needed for matching at arbitrary depth [path-matching-20261025T213038-jay-flowers]. Add regression cases for each spelling and check candidate extraction separately when a shell command changes directories [path-matching-20261025T213038-jay-flowers].

Treat extracted tokens as partial evidence, not as a complete description of the files a tool can reach [security-20261026T014814-jay-flowers, security-20261030T221841-jay-flowers, security-20261030T221954-jay-flowers]. For protected filenames, normalize dot segments before comparison, prefer basename equality to matching a fixed directory suffix, and supplement extraction with a case-insensitive scan of raw arguments for the literal filename [security-20261026T014814-jay-flowers, security-20261030T221841-jay-flowers]. The raw scan helps with bare filenames but does not resolve shell expansion: an extractor can split a glob into fragments, leaving neither the extracted tokens nor the raw text with the protected literal [security-20261030T221954-jay-flowers]. Make protected-segment matching wildcard-aware or conservatively block patterns that could reach protected state, and test relative paths after directory changes, traversal, quoting, variable indirection, and glob spellings [security-20261030T221841-jay-flowers, security-20261030T221954-jay-flowers].

Protect ancestor directories as well as individual files: in FR-061, containment checks and protected-basename scans did not cover an operation on the directory holding the protected state [path-security-20261030T221812-jay-flowers]. Compare normalized path segments so an operation on an ancestor is in scope, and either track the working directory across calls in each session or block standalone `cd` where the guard cannot account for its effect on later calls [path-security-20261030T221812-jay-flowers].

## Preserve coverage when reducing false positives

Separating operational arguments from prose prevents a mention in edit content from being mistaken for a file operation, but a fixed allowlist of operational keys can silently drop protection for custom or MCP tools [security-20261030T221855-jay-flowers]. In FR-061, narrowing the non-shell scan removed coverage previously provided by the key-agnostic `approvals.json` check, while the README still described the block without qualification [security-20261030T221855-jay-flowers]. Prefer excluding known content keys over requiring known path keys, rerun the previous guard’s regression corpus against the narrower scan, and update the documentation in the same change [security-20261030T221855-jay-flowers]. Add the full set of path-coverage checks when introducing each protected file, rather than assuming a mitigation for one file automatically applies to the next [security-20261030T221841-jay-flowers].

When two checks must recognize the same operational arguments, have both call a named helper such as `operationalArgs(toolName, args)` rather than duplicate the filter [architecture-20261031T210508-jay-flowers]. In FR-064, `findUnreferencedPath` copied the filtering and shell branching from `checkProtectedState`; sharing `CONTENT_ARG_KEYS` kept the vocabulary aligned but did not prevent the filtering or branching from drifting [architecture-20261031T210508-jay-flowers].

## Verify which checks survive exemptions

For every risk-acceptance claim that a check “still applies,” trace its call site and verify that it runs outside any early return or shared guard that exempts the tool class in question [design-accuracy-20261031T210515-jay-flowers]. In the trace-pipeline design’s console-name-collision case, the reward-hacking and directive checks ran in the unconditional prefix of `verifyToolIntent`, but `checkProtectedState` sat inside the exempted block and did not run, despite the design naming it as a surviving mitigation [design-accuracy-20261031T210515-jay-flowers].

## Keep the supervision control plane outside agent-writable state

Classify protected files by when they take effect, not just where they live: `approvals.json` is read on each gated call, so runtime tampering can affect the next decision, unlike changes to directives loaded at startup [security-20261026T014814-jay-flowers]. Startup-only state still matters: opencode-supervisor 2.5.0 accepted project-local settings that could weaken enforcement or select an auditor that failed open, with the change taking effect on the next plugin start [security-20261030T221801-jay-flowers].

Inventory every configuration tier the supervised agent can write, and reserve enforcement-disabling settings for engineer-trusted tiers such as environment variables or user-global configuration outside the project [security-20261030T221801-jay-flowers]. Log successfully applied security settings at startup so unexpected overrides are visible, and check any claim that configuration cannot bypass enforcement against the actual settings the plugin accepts [security-20261030T221801-jay-flowers].

Policy presented to the model or auditor as engineer-trusted needs provenance that accounts for the supervised agent’s write access [trusted-config-20261025T213042-jay-flowers]. In opencode-supervisor 2.2.0, directives loaded from `.opencode/supervisor/directives/` at startup could turn agent-authored text into trusted prompt content or impose overly broad blocks in later sessions; logging only a count did not show which directives were loaded [trusted-config-20261025T213042-jay-flowers]. Log directive IDs at startup and document the project-directory trust assumption: where the platform already grants project files equivalent authority, the incremental risk is stealth and mislabeled trust rather than new privilege [trusted-config-20261025T213042-jay-flowers].

## Bound both fail-open decisions and matcher cost

Give fail-open timeouts a per-session budget whenever the supervised party can create the condition that triggers the wait [security-20261031T181810-jay-flowers]. In FR-067, agent-generated activity could keep audits pending, turning a bounded wait into repeated allow-after-timeout decisions for an entire session [security-20261031T181810-jay-flowers]. Log each timeout outcome; once the fail-open budget is exhausted, block and tell the caller that the audit is still unsettled [security-20261031T181810-jay-flowers].

Compile static policy patterns once at load time, and extend that startup step when adding a rule type rather than compiling inside a hot-path matcher [efficiency-20261025T213031-jay-flowers]. In the engineer-directives change, `compileEnforcement` already precompiled enforcement globs, but `matchTriggers` rebuilt unchanged trigger globs on every tool call, constructing up to 200 regular expressions per call [efficiency-20261025T213031-jay-flowers].

Bound synchronous matching separately: a promise-based timeout cannot fire while a backtracking regex monopolizes the plugin’s event loop, and a shared process can stall across sessions [security-20261031T210504-jay-flowers]. In the FR-066 trace check, both the glob pattern and the trace token could be agent-authored, so review the cost of matching adversarial inputs on both sides [security-20261031T210504-jay-flowers]. Enforce wildcard-count and token-length limits inside the shared glob compiler so all callers inherit them, route over-limit trace inputs through the concrete substring path, and regression-test that a worst-case pattern/token pair returns a bounded verdict [security-20261031T210504-jay-flowers].
