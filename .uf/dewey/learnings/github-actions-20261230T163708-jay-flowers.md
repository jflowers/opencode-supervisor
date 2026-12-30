---
tag: github-actions
author: jay-flowers
category: gotcha
created_at: 2026-12-30T16:37:08Z
identity: github-actions-20261230T163708-jay-flowers
tier: draft
as_of: "opencode-supervisor@dd3dae0e7f5d8a4ecce4f858b306787756877638"
---

GitHub reusable-workflow jobs cannot read the caller workflow's env context, so every pin they consume (gaze-version, setup command, reusable-workflow SHA) must be repeated as an explicit input in each consuming job. opencode-supervisor's ci.yml now has two reusable consumers (gaze-gate and gaze-ai-report); its "Check the pins agree" step enforces exactly two matching copies of each pin and a single shared reusable-workflow SHA, so a Dependabot bump that moves only the uses: SHA fails CI until the env GAZE_VERSION and both gaze-version inputs move with it. A future third reusable consumer must raise the expected copy count (2) inside the agree() helper.
