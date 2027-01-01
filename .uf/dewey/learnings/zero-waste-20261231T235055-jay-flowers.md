---
tag: zero-waste
author: jay-flowers
category: pattern
created_at: 2026-12-31T23:50:55Z
identity: zero-waste-20261231T235055-jay-flowers
tier: draft
as_of: "opencode-supervisor@cd6557e9574bee7b27e63f6ff7f94b3f1acfd8bf"
---

Orphaned convention packs are loaded via directory auto-discovery, so disk presence overrides documentation: removing the 4 orphaned pack files (.opencode/uf/packs/go.md, go-custom.md, python.md, python-custom.md) immediately aligned the repository with AGENTS.md's 13-pack inventory and satisfied the Zero-waste rule without touching code, showing that for scaffolding-generated packs the filesystem is the source of truth and must be trimmed atomically with documentation updates.
