# opencode-supervisor Constitution

opencode-supervisor sits inside someone's coding session. It can interrupt
the agent and block its tools, so a mistake here stops real work. These
principles keep it useful and out of the way. MUST and MUST NOT bind every
change.

This constitution is the project's own. The project uses the Unbound Force
toolkit but is not an Unbound Force project, and that org's constitution does
not apply here.

## Core Principles

### I. Never Break the Session

- When supervision itself fails, the agent's work MUST continue. An error in
  a hook, an audit or a repair MUST be logged and MUST NOT reach the session.
- The only error the plugin throws on purpose is a tool block.
- A check that didn't run MUST NOT be reported to the agent or the engineer
  as a review that passed.
- When OpenCode lacks a hook or an API, the feature that needs it MUST turn
  itself off and leave the rest working.

### II. The Engineer's Rules Hold

- Approvals, external-access grants and the guard lock MUST fail closed: when
  one can't be read or checked, the call stays blocked or the guard stays on.
- The guard MUST block tool calls that touch the engineer's approvals,
  grants, directives and supervisor configuration. The plugin MUST NOT write
  those files itself.
- With the guard lock on, a repository's own files and environment MUST NOT
  be able to weaken the guards.
- A new setting that weakens a guard MUST respect the lock.

### III. Everything Is Bounded

- Every steer, interrupt, audit retry, repair, wait and side session MUST
  have a limit, and concurrent work MUST NOT get past it.
- Matching on text the agent wrote MUST have a fixed cost limit. A timeout
  can't stop a pattern that blocks the event loop.
- Stored state and the memo MUST have size limits.

### IV. Findings Must Be Fair

A false finding costs more than a missed one: it teaches the agent and the
engineer to ignore the supervisor.

- A finding based on the goal or a directive MUST quote a rule that exists.
- The engineer's later messages amend the goal. Following them MUST NOT be a
  finding.
- The auditor MUST see the evidence the step relied on, and MUST be told when
  that evidence is cut short.
- A block or a critique MUST say what was wrong and what to do next.
- A fix for a false block MUST NOT remove protection elsewhere. When it
  narrows what is scanned, tests MUST show what is still caught.

### V. A Good Neighbor

- Audit and repair traffic MUST stay out of the supervised conversation. Side
  sessions MUST be deleted afterwards and MUST NOT be supervised themselves.
- The plugin MUST keep arguments that other plugins add, and MUST NOT blame
  the agent for them.
- Diagnostics MUST go to OpenCode's log, never the terminal, and MUST NOT
  include secret values.
- The engineer chooses the models. The plugin MUST NOT call a model provider
  directly.
- The published package SHOULD have no runtime dependencies.

### VI. Tests Prove Behavior

- Every behavior change MUST have a test that fails without it, including its
  failure paths.
- Tests MUST pass under both Bun and Node, without network access or the
  developer's own configuration.
- A change that relies on how OpenCode behaves SHOULD be checked in a real
  session. A hook accepting a value doesn't prove the model received it.
- Quality checks MUST NOT be loosened to merge a change.

## Development Workflow

- Changes MUST land through a pull request with CI passing and an approving
  review.
- A change to what is audited, blocked, repaired or configurable MUST start
  with a spec that has numbered requirements. A fix that restores specified
  behavior, and changes to docs, CI or dependencies, don't need one.
- User-visible changes MUST update the README and CHANGELOG in the same PR.

## Governance

- This constitution takes precedence over other guidance in this repo.
- Only the owner amends it, by pull request. Agents MAY propose an amendment
  but MUST NOT change a principle to make their own change pass.
- Versions follow semantic versioning: MAJOR removes or redefines a
  principle, MINOR adds one, PATCH clarifies.
- Reviews treat a broken MUST as critical. A SHOULD can be set aside with a
  stated reason.

**Version**: 2.0.0 | **Ratified**: 2026-12-24 | **Last Amended**: 2026-12-24
