---
tag: review-dispatch
author: jay-flowers
category: context
created_at: 2027-01-01T08:56:57Z
identity: review-dispatch-20270101T085657-jay-flowers
tier: draft
as_of: "opencode-supervisor@507c04d9e72c154aa35cb02470ab5e4fbef653a4"
---

Round record (opsx/support-opencode-v1-and-v2-from-one-pack, 2027-01-01, head 507c04d, correlation f8b4174e): the fresh code-review council round ran 5 reviewers (adversary heavy, architect/curator/guard standard, sre lightweight) over the 27-file dual-runtime diff; verdict APPROVE WITH ADVISORIES (canonical ESCALATED), 5 findings all action=defer (1 MEDIUM blog-opportunity untracked, 4 LOW: test-v2 job cap below the smoke harness's worst-case phase sum, v2 O(transcript) reads documented with a revisit trigger, v1 floor 1.18.29 not continuously binary-verified, .ripwire_quality_acks committed per-machine state), zero act-now findings, no fix loop needed. Two operational lessons from the round: (1) a resumed pipeline can race a parallel session to the same CI fix — the remote branch had an equivalent buildConfig gaze-gate fix pushed 3 minutes before this session's local one; re-fetch and re-check the remote head before committing a local repair, and never force-push over a sibling's landed work (discard the unpushed duplicate instead). (2) Under a supervised opencode session, ambient OPENCODE_SUPERVISOR_MODE makes 8 audit tests fail locally that pass in CI — replicate CI's clean env (unset the variable, isolate XDG_CONFIG_HOME) before classifying failures as branch-caused; the identical 8 failures at a stashed clean tree prove them environmental.
