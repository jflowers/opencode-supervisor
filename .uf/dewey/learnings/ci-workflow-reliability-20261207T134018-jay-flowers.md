---
tag: ci-workflow-reliability
author: jay-flowers
category: gotcha
created_at: 2026-12-07T13:40:18Z
identity: ci-workflow-reliability-20261207T134018-jay-flowers
tier: draft
as_of: "opencode-supervisor@4fe912b237080b9cc38d52fde296bd9e83e2b539"
---

When a CI job is meant to fail on zero coverage read from a tool report, guard the percentage robustly: a regex like `0(\\.0)?%` matches `0%`/`0.0%` but not `0.00%`, and a companion `[0-9.]+%` presence check will then accept the zero value, silently publishing 0% scores instead of failing. Parse the numeric value and compare to 0, or match `^0+(\\.0+)?%$`.
