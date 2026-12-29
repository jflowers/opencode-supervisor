---
topic: tool-guard
tier: draft
compiled_at: 2026-12-29T14:59:13Z
compiled_by: dewey-distill-auto
synthesis_model: gpt-6.2-sol
sources:
  - tool-guard-20261030T221819-jay-flowers
  - tool-guard-20261030T221820-jay-flowers
  - tool-guard-20261030T221906-jay-flowers
  - spec-alignment-20261025T213024-jay-flowers
  - tool-guard-content-keys-20261030T222004-jay-flowers
---

# tool-guard

## Protecting engineer-authored state

The `opencode-supervisor` guard (`FR-061`) protects engineer-authored approvals, configuration files, and directives by checking normalized path tokens for non-bash tools and raw command text for bash [tool-guard-20261030T221906-jay-flowers].

## What to scan

Normalize those tokens lexically by converting backslashes to forward slashes, collapsing `..` segments, and folding leading dots so `.opencode` and `opencode` match the same protected fragment across project and global tiers [tool-guard-20261030T221906-jay-flowers].

For bash, scan only the lowercased command string, with a 64 KiB cap, to catch commands such as `cd .opencode/supervisor && cat config.json`, where the directory and filename appear separately and the path tokenizer cannot extract the full path [tool-guard-20261030T221906-jay-flowers, tool-guard-20261030T221819-jay-flowers]. Match a compound path fragment such as `opencode/supervisor`, not independent substrings such as `supervisor` and `config.json` appearing anywhere in the input [tool-guard-20261030T221819-jay-flowers]. Normalization catches traversal spellings, while the raw command scan catches the directory fragment written verbatim in the `cd` form [tool-guard-20261030T221819-jay-flowers].

When a new enforcement feature reuses a shared best-effort extractor, test the feature’s spec scenarios through the full guard pipeline, not just its pure functions [spec-alignment-20261025T213024-jay-flowers]. In the engineer-directives change, direct tests of the `forbidPath` glob compiler showed that `.env*` matched `.env.local` [spec-alignment-20261025T213024-jay-flowers]. But the guard used the same fixed-extension path extractor as the verified-trace check, and its extension list (`ts|tsx|js|json|py|md|sql|sh`) did not pass `.env.local` to the matcher, leaving the canonical scenario unenforceable end to end [spec-alignment-20261025T213024-jay-flowers].

## Keep write and edit payloads out of the scan

Serializing the entire argument object for scanning can block a documentation edit merely because it mentions `approvals.json` or both `supervisor` and `config.json`, incorrectly reporting that the edit touched protected state [tool-guard-20261030T221820-jay-flowers].

Where a scanner uses a content-key blocklist, operator docs should list the exact exemptions and explain the fail-closed behavior for unknown keys rather than promising that write content is never scanned [tool-guard-content-keys-20261030T222004-jay-flowers].

## Known limits

Document literal protected-path quotations in scanned command text as an accepted false positive; ordinary write and edit payloads remain outside the scan [tool-guard-20261030T221819-jay-flowers, tool-guard-20261030T221906-jay-flowers]. Custom tools that use nonstandard path-argument names can escape the normalized path check, a known false negative [tool-guard-20261030T221906-jay-flowers].

## Open Conflicts

**Operational-key allowlist.** For non-bash tools, extract path tokens only from operational argument keys: `filePath`, `path`, `directory`, and `pattern` [tool-guard-20261030T221906-jay-flowers]. Never scan write or edit payloads such as `content` and `newString`: they are data, not paths the tool operates on [tool-guard-20261030T221819-jay-flowers, tool-guard-20261030T221906-jay-flowers].

**Content-key blocklist.** An `extractPolicyPaths`-style scanner exempts only `content`, `oldString`, and `newString` and scans every other top-level string argument [tool-guard-content-keys-20261030T222004-jay-flowers]. With that approach, an MCP or custom edit tool can be blocked merely because prose passed under `text`, `patch`, `diff`, or `body` mentions a protected path [tool-guard-content-keys-20261030T222004-jay-flowers].
