---
tag: ci-cd
author: jay-flowers
category: gotcha
created_at: 2027-01-01T08:56:54Z
identity: ci-cd-20270101T085654-jay-flowers
tier: draft
as_of: "opencode-supervisor@507c04d9e72c154aa35cb02470ab5e4fbef653a4"
---

When a CI job wraps a harness that carries its own per-phase timeouts, set the job's timeout-minutes above the harness's worst-case timeout sum. If the job cap is smaller (opencode-supervisor's test-v2: 30-min cap vs ~36-min worst-case sum of the v2-smoke phases — 120s pack + 300s install + 270s plugin-list retries + 7 scenarios × 195s), the cap fires first under degradation and preempts the structured failure output the harness was built to emit (per-assertion lines, stderr/stdout tails, kept-artifact paths). The leg then fails with only the runner's generic timeout message, and the operator loses the actionable diagnostics. Budget the job cap from the sum of the inner timeouts, not from the happy-path runtime.
