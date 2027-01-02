---
tag: opencode-supervisor
author: jay-flowers
category: gotcha
created_at: 2027-01-02T00:51:52Z
identity: opencode-supervisor-20270102T005152-jay-flowers
tier: draft
as_of: "jflowers/opencode-supervisor@dd42a19"
evidence:
  - "scripts/v1-smoke.mjs"
  - "scripts/v2-smoke.mjs"
  - "src/arg-repair.ts"
  - "openspec/changes/fix-false-v2-errors-in-v1-terminal-app/specs/opencode-compat/spec.md"
---

Extending the v1 CI smoke leg (opencode 1.19.0) with opencode run guard scenarios hits three host-specific constraints, all probed on the real binary: (1) v1's /experimental/tool endpoint (what fetchToolSchemas reads via client.tool.list) lists builtins and plugin tools but NEVER MCP tools, so tool-argument repair can never see an MCP schema on v1 — repair scenarios must ride a builtin tool (todowrite is the only builtin with an array-of-objects param and a plain JSON schema there); (2) when wire tool args parse to a JSON string, the v1 host re-wraps them as {value: <string>} for the tool hook, so the v2 smoke leg's root-stringified repair shape is unrecoverable on v1 — emit a stringified VALUE under the param key instead (parseStringifiedValues tier); the unrepaired control rejects with 'invalid arguments' (lowercase, vs v2's 'Invalid arguments'); (3) v1 derives the auditor model from the session model, so a full-mode smoke script that emits a reasoning step sends an audit request to the same mock model and desyncs the scripted-turn index — full-mode scripts must omit reasoning steps (repair-only strips the audit, so its reasoning step is safe).
