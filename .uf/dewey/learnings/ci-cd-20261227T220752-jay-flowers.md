---
tag: ci-cd
author: jay-flowers
category: pattern
created_at: 2026-12-27T22:07:52Z
identity: ci-cd-20261227T220752-jay-flowers
tier: draft
as_of: "opencode-supervisor@34fbb5f7c4cc5d71eaa2630e63de37643cf99ba4"
---

GitHub Actions reusable-workflow `with:` inputs cannot reference the caller's `env` context, so version pins that must flow into a reusable workflow call have to be literals. Hoist the shared pins to workflow-level `env`, repeat them as literals only in the reusable call, and add a grep step in a sibling job that fails CI when any copy drifts — one version bump then has to touch every copy or the build goes red.
