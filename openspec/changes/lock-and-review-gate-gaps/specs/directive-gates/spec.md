# directive-gates

## ADDED Requirements

### Requirement: FR-122 Review gates open only on a completed peer audit

A verified-trace entry SHALL record whether the auditor model itself
passed the step. An entry that passed because the audit failed open
(FR-005), no auditor model is set (FR-060), or a finding was dropped
(FR-113) SHALL NOT carry that record and SHALL NOT open a review gate.
It SHALL still serve the file-path trace check.

#### Scenario: an auditor outage keeps the gate closed

- **GIVEN** a review gate on `src/billing/**`
- **AND** an audit of a step naming `src/billing/invoice.ts` that failed
  open
- **WHEN** a tool call edits that file
- **THEN** the call is blocked and the reason names `auditorModel`

#### Scenario: no auditor model keeps the gate closed

- **GIVEN** a review gate and no auditor model
- **WHEN** `request_audit` passes on invariants alone and the call is
  retried
- **THEN** the call is blocked

#### Scenario: the trace check is unaffected by an outage

- **GIVEN** an audit of a step naming `src/a.ts` that failed open
- **WHEN** a tool call edits `src/a.ts`, which no review gate covers
- **THEN** the call proceeds

### Requirement: FR-123 An unreviewed step says why the gate is closed

When the only passed entries that reference a gated path lack a peer
verdict, the block reason SHALL say that the audit ended without the
auditor model's approval and SHALL name the `auditorModel` setting. A
`request_audit` result without a peer verdict SHALL say that review
gates stay closed.

#### Scenario: the agent learns the audit did not count

- **GIVEN** no auditor model
- **WHEN** `request_audit` passes on invariants alone
- **THEN** its result says review gates stay closed

## MODIFIED Requirements

### Requirement: Review gate trace requirement

The plugin SHALL support `review` rules in the supervisor
fence, each an object with a `path` glob. When a tool call's
arguments touch a path matching a review rule, the call
SHALL be blocked unless the verified trace contains a step
referencing that path that the auditor model passed (FR-122).
Review gates SHALL block on an empty verified trace. The block
reason SHALL state the required path and instruct the agent to
reason about the path and pass a peer audit first (including
via the `request_audit` tool) before retrying.

#### Scenario: review gate blocks without trace reference
- **WHEN** a directive declares `review: [{path:
      "src/billing/**"}]` and a tool call touches
      `src/billing/invoice.ts` with no verified step
      referencing it
- **THEN** the call is blocked naming the path and the
      audit-first instruction

#### Scenario: trace reference admits the call
- **WHEN** the verified trace contains a step referencing
      `src/billing/invoice.ts` that the auditor model passed
      and a tool call touches that path
- **THEN** the call proceeds

#### Scenario: empty trace blocks review-gated paths
- **WHEN** the verified trace is empty and a tool call
      touches a review-gated path
- **THEN** the call is blocked with the audit-first
      instruction

#### Scenario: agent-console tools stay reachable
- **WHEN** a call to a tool the plugin itself registers in its
      agent console (`remind_me`, `forget_reminder`, `recall`,
      `report`, `request_audit`) matches a review rule
- **THEN** the call proceeds without gate evaluation, keeping
      the supervision channel reachable
