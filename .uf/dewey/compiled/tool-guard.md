---
topic: tool-guard
tier: draft
compiled_at: 2026-12-08T06:00:48Z
compiled_by: dewey-distill-auto
synthesis_model: gpt-6.2-sol
sources:
  - tool-guard-20261030T221819-jay-flowers
  - tool-guard-20261030T221820-jay-flowers
  - tool-guard-20261030T221906-jay-flowers
---

# tool-guard

## Protecting engineer-authored state

The `opencode-supervisor` guard (`FR-061`) protects engineer-authored approvals, configuration files, and directives by checking normalized path tokens for non-bash tools and raw command text for bash [tool-guard-20261030T221906-jay-flowers].

## What to scan

For non-bash tools, extract path tokens only from operational argument keys: `filePath`, `path`, `directory`, and `pattern` [tool-guard-20261030T221906-jay-flowers]. Normalize those tokens lexically by converting backslashes to forward slashes, collapsing `..` segments, and folding leading dots so `.opencode` and `opencode` match the same protected fragment across project and global tiers [tool-guard-20261030T221906-jay-flowers].

For bash, scan only the lowercased command string, with a 64 KiB cap, to catch commands such as `cd .opencode/supervisor && cat config.json`, where the directory and filename appear separately and the path tokenizer cannot extract the full path [tool-guard-20261030T221906-jay-flowers, tool-guard-20261030T221819-jay-flowers]. Match a compound path fragment such as `opencode/supervisor`, not independent substrings such as `supervisor` and `config.json` appearing anywhere in the input [tool-guard-20261030T221819-jay-flowers]. Normalization catches traversal spellings, while the raw command scan catches the directory fragment written verbatim in the `cd` form [tool-guard-20261030T221819-jay-flowers].

## Keep write and edit payloads out of the scan

Never scan write or edit payloads such as `content` and `newString`: they are data, not paths the tool operates on [tool-guard-20261030T221819-jay-flowers, tool-guard-20261030T221906-jay-flowers]. Serializing the entire argument object for scanning can block a documentation edit merely because it mentions `approvals.json` or both `supervisor` and `config.json`, incorrectly reporting that the edit touched protected state [tool-guard-20261030T221820-jay-flowers].

## Known limits

Document literal protected-path quotations in scanned command text as an accepted false positive; ordinary write and edit payloads remain outside the scan [tool-guard-20261030T221819-jay-flowers, tool-guard-20261030T221906-jay-flowers]. Custom tools that use nonstandard path-argument names can escape the normalized path check, a known false negative [tool-guard-20261030T221906-jay-flowers].
