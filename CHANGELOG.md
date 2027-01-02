# Changelog

All notable changes to this project are documented in this file.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

### Fixed

- The README gives the install and upgrade commands for OpenCode v2. It
  showed only v1's `opencode plugin <package> --global`, which v2
  rejects; v2 uses `opencode plugin add <package>`.

## [2.17.0] - 2027-01-01

### Added

- CI fails the build on Bun-only APIs. The new `npm run
  check:bun-usage` scan rejects any `Bun.` global access or `bun:`
  module import in `index.ts` and `src/`, the sources that ship to
  both OpenCode runtimes. The typecheck cannot catch this: tsconfig
  loads `bun-types`, so a Bun global typechecks fine and only fails
  at runtime on a host without Bun. The required `test` job, the
  release checks and `prepublishOnly` all run it (FR-131).
- **One package now runs on both OpenCode v1 and v2.** The default
  export is the dual-runtime shape
  `{ ...Plugin.define({ id, setup }), server }`: a v1 host calls
  `server()`, a v2 host calls `setup(ctx)`, and both load the same
  tarball with no separate entry points. Supported ranges: v1
  `>=1.18.29 <2.0.0` — 1.18.29 is the first release with the
  object-entry `server()` shape — and v2 `>=2.7.0 <3.0.0`, declared
  in `engines.opencode` and documented in README Section 9 (FR-124,
  FR-130, #166). The v2 SDK, `@opencode/plugin`, joins the package
  as an exact-pinned dependency — `2.7.0`, never a range, so a host
  cannot resolve a `Plugin.define` shape the build was never tested
  against — beside the v1 peer SDK `@opencode-ai/plugin`, whose
  floor moves from 1.19.0 to 1.18.29 (FR-125).
  Spec deltas:
  `openspec/changes/support-opencode-v1-and-v2-from-one-pack/specs/`.
- On v2, `setup(ctx)` wires the same behaviors through the `ctx`
  API, and a `ctx` domain that is absent, mismatched, or throws
  during setup never interrupts the supervised session: a
  convenience feature (audit steering, memo enrichment, argument
  repair, text tool-call recovery) disables itself with a logged
  error and a memo or console notice, while security wiring (the
  tool guard, the external-access gate, the protected-state check)
  attempts every v2 registration path before declaring a guard
  inactive — an inactive guard is recorded as a console report that
  report-flood eviction cannot drop, plus a load-time log entry —
  and a registered guard whose check throws fails closed (FR-124).
  Diagnostics differ on v2: the v2 plugin context exposes no
  logging API, so every plugin diagnostic — including the
  load-time degradation entries — falls back to the server
  process's console under the same `opencode-supervisor` service
  tag, still fire-and-forget (FR-124; README Section 7). The v2
  plugin context also has no config domain: the derived
  host-model tier never resolves there, so with no `auditorModel`
  set, v2 runs the deterministic invariants only — the identity
  log and its warning say so in v2-specific wording rather than
  promising a v1-style retry (FR-124; README Section 9).
  Per-session data (goal, agent, command, parentID) comes from
  session events on v2, never from `ctx.location`, which is per
  plugin instance (FR-132). A load's degradation records live
  exactly as long as the load: seeded into sessions born under
  it, cleared at unload, so no session inherits notices from a
  load it never belonged to.
- The external-access gate is host-agnostic. OpenCode v2 permits
  paths outside the project by default where v1 asks; the supervisor
  gate stays opt-in on both hosts and independent of the host
  setting — `enabled: false` (the default) gates nothing on either
  host, and an enabled gate blocks uncovered external writes
  regardless of what the host would allow (FR-082, via FR-129).
- CI proves the package on v2. The new `test-v2` job installs a
  pinned OpenCode 2.7.0 binary (version and SHA256 pinned in the
  workflow env, download URL constructed from the pin), verifies the
  digest before the binary runs, loads the built package, and
  exercises goal capture, audit pass/fail, a tool-guard block,
  argument repair, text tool-call recovery, the memo and agent
  console, the external-access gate, and `repair-only` mode —
  failing when a behavior diverges from its v1 outcome. It is wired
  into the required `check` beside the v1 legs (FR-127, FR-128).

### Changed

- `npm run verify:package` pins the dual-runtime manifest before
  publish: both export keys must name the one entry file, the
  shipped `index.ts` must carry the `...Plugin.define` spread beside
  `server`, the v2 SDK must stay an exact-pinned dependency, and the
  v1 SDK must stay a peer dependency (FR-124, FR-125).

### Fixed

- The OpenCode v1 terminal app no longer prints false v2 wiring errors.
  OpenCode 1.19.0 loads one module through two plugin systems, and the
  terminal app calls the plugin's v2 `setup(ctx)` too — its `ctx`
  carries none of the v2 identity domains, so startup printed nine
  false `v2 adapter: … wiring failed` errors over a working v1 load
  (#196). `setup()` now verifies the host first (`isV2Context`: `ctx`
  a non-null object, `location.directory` a string, `app` present,
  exception-safe) and no-ops on a non-v2 host — nothing wired, no
  `v2 adapter:` logs, no degradation records, no `hostRuntime` change
  (FR-133..FR-135). A verified v2 host with a missing or throwing
  `ctx` domain still reports and degrades per feature with
  eviction-protected records (FR-136), and v1 blocking and repair
  behavior are unchanged (FR-137). The new `test-v1` CI leg, wired
  into the required `check`, proves it on the real binary:
  `scripts/v1-smoke.mjs` boots a pinned, digest-verified OpenCode
  1.19.0 headlessly, asserts supervisor tool registration, fails on
  any `v2 adapter` line, and drives the tool-guard, external-access,
  protected-state, and repair-only scenarios (FR-138).
  Spec deltas:
  `openspec/changes/fix-false-v2-errors-in-v1-terminal-app/specs/opencode-compat/spec.md`.

## [2.16.3] - 2026-12-31

### Added

- CI reports code risk with Gaze. The Bun test run now writes lcov
  coverage, and two report-only jobs score `src/` and `index.ts`
  with Gaze and the `reading-stone` TypeScript analyzer: CRAP
  (complexity against line coverage) and GazeCRAP (complexity
  against what the tests assert). The report lands in the run
  summary; the AI report runs where the opencode secret is set.
  Neither report job fails the build on a score (FR-117..FR-119).
- CI blocks merges that add code risk. On pull requests, Gaze's
  reusable gate scores the PR and its base commit, each with its own
  coverage from the same test command, and fails the required `check`
  when the PR adds a function over CRAP or GazeCRAP 15, or makes a
  function worse and leaves it over 15. Debt already on `main` does
  not fail a PR that leaves it no worse. The gate fails when either
  side's coverage is missing or reads as 0%. A failing base test run
  still writes its coverage, so a red base scores instead of failing
  every open PR. The report jobs move to Gaze v2.11.1 with it
  (#150, #154).
- The documented Node 22.18 fallback floor is enforced and tested:
  `package.json` declares `engines.node: ">=22.18"`, and CI runs
  `npm run test:node` on Node 22.18 in a new `test-node` job wired
  into the required `check`, so the floor is proven rather than
  assumed. The floor exists because `node --test` runs the TypeScript
  sources through type stripping, on by default only from 22.18.
  AGENTS.md's testing note now says Node 22.18+, matching the runtime
  line (#143).

### Changed

- **Review gates need a real review.** A `review` rule now opens only
  when the auditor model itself passed a step naming the path. Before,
  the gate also opened when the auditor failed, when no auditor model
  was set, or when a finding was dropped, so an auditor outage removed
  the gate. If you use `review` rules without an auditor model, they now
  always block: set `auditorModel`, or remove the rule. The block reason
  and the `request_audit` result say when an audit didn't count
  (FR-122, FR-123).
  Spec deltas:
  `openspec/changes/lock-and-review-gate-gaps/specs/directive-gates/spec.md`.
- Constitution v2.0.0 ratified: user-visible changes MUST update the
  README and CHANGELOG in the same PR (#141).

### Fixed

- Orphaned convention packs removed from disk. `.opencode/uf/packs/` still
  contained `go.md`, `go-custom.md`, `python.md`, and `python-custom.md`
  after the pack-list trim in `AGENTS.md`; directory auto-discovery loaded
  them despite the Zero-waste rule (#145).
- The audit and repair side-session timeouts now hold the event loop
  open until they fire. Both timers were unref'd, so with a hung prompt
  transport and nothing else pending, the loop drained before the
  timeout rejection was delivered — on Node 22.18 that cancelled the
  remaining audit tests and failed the new `test-node` CI leg. The
  timers are cleared on every path, so they never outlive their race
  (#143).
- `lockGuards: true` now covers settings that weaken a guard without
  turning it off. A project config, plugin options, or the environment
  can no longer raise `maxTimeoutFailOpens` or
  `maxCoveredTimeoutFailOpens`, or select `stripMode: "strict"`, which
  could leave the trace check with nothing to check against (FR-120).
  They can't replace an `auditorModel` your global file sets, either
  (FR-121). Each ignored value logs a warning.
  Spec deltas:
  `openspec/changes/lock-and-review-gate-gaps/specs/supervisor-config/spec.md`.

## [2.16.2] - 2026-11-25

### Fixed

- The auditor now sees what you type after the first message. The
  goal is only the session's first user message, and nothing later
  reached the audit. In a `/uf.unleash` run, after the engineer typed
  "the auditor is incorrect. please proceed and retry", the step
  that retried was failed as "prompt injection" that "fabricates
  authorization". Every audit now lists the last five human-typed
  messages after the goal (oldest first, each cut to 1,500
  characters) and tells the auditor they amend the goal and that
  following them is not an injection. The plugin's own steers never
  count. FR-113's rule lookup searches them too (FR-116).

## [2.16.1] - 2026-11-25

### Changed

- Docs and specs: the 2.15.0 requirement that audits see the
  session's completed tool calls is renumbered FR-115. It had
  reused FR-111, already taken by the 2.14.2 subagent critique
  skip. No behavior change.

## [2.16.0] - 2026-11-25

### Fixed

- The auditor no longer calls a step's claim hallucinated when the
  evidence is a later line of an earlier tool's output, or the
  result of the call the step makes. In a `/debug` run, a step that
  cited `debug_experiment_end`'s last line ("Reset verified ... r3,
  fingerprint matches") and then called `debug_conclude` got a
  finding after `debug_conclude` had already returned FIXED with
  its proof (#91). The progress list showed only the first 80
  characters of each output, and the audit judged the step before
  its call ran. Recent calls now show the start and end of their
  output, the auditor is told outputs are excerpts, and a failed
  minor peer finding is checked once more with the calls that
  completed while the audit ran. A passing re-check drops the
  finding (FR-114). Those results count as evidence for what the
  step claimed, never as an excuse for breaking the goal or a
  directive; severe findings still interrupt at once, without a
  re-check; and a step citing a call that never ran is still
  flagged.
- The auditor can no longer stop a session with a rule it made up.
  A `/uf.unleash` run stopped after a finding claimed "Spec substeps
  5/6 require 'emit envelope error and STOP' on failure/timeout";
  substep 5 has no such rule, and the agent noticed but deferred to
  the audit. A finding based on the session goal or engineer
  directives must now quote its rule verbatim in the verdict's
  `rule` field. A quote that isn't in the goal or directive text
  (or is under four words) drops the finding and logs a warning; a
  found quote is appended to the critique as `Rule cited: "..."`.
  The prompt also says a rule applies only within the scope its own
  text gives it (FR-113).

## [2.15.0] - 2026-11-24

### Fixed

- The auditor no longer reports an ordering violation for a step
  whose prerequisite already succeeded earlier in the session. Each
  reasoning part was audited alone, as "Step 1", with only the
  session goal, so a goal rule such as "Do not edit any code before
  debug_open succeeds" read as broken by any step that edits. A live
  `/debug` run got "Step 1 edits src/duration.ts before debug_open
  succeeds" five tool calls after `debug_open` succeeded (#87). The
  audit prompt now lists the session's completed tool calls (the most
  recent 40, oldest first) as context, and tells the auditor that a
  listed prerequisite already happened and that step numbers count
  only the audited steps (FR-115).

## [2.14.2] - 2026-11-24

### Fixed

- Audit critiques no longer abort or steer subagent sessions (any
  session with a parent, including children another plugin makes
  with `session.create({ parentID })`). The abort made the parent's
  blocking `session.prompt` fail with `MessageAbortedError`, and the
  steer replaced the child's reply with one from the default agent
  (unbound-force/unbound-force#1199). The critique is recorded as
  withheld, still shows in the child's memo, and spends no
  `maxRegenerations` slot; the tool guard still blocks severe
  findings at execution (FR-111).
- Critique steers and text tool-call corrections now run under the
  agent and model of the session's latest user message instead of
  OpenCode's default agent and model (FR-112).

## [2.14.1] - 2026-11-23

### Fixed

- A glob in a tool argument no longer counts as touching
  `approvals.json` unless the folders before it could be the
  `.opencode/supervisor` folder. Prose such as `opsx/*` in a
  free-text argument (seen in `dispatch_review_runs`'s
  `review_context`) had blocked the call. `supervisor/*`, `**/*.json`,
  and a bare `*` still block (FR-108).
- A protected-state block no longer tells the agent to ask for an
  `approvals.json` entry. Agents read that as a missing approval,
  asked the engineer for one (no approval can unblock this block),
  and wrote the path into their retry, which was blocked again. The
  reason now names the argument that held the protected path, says
  no approval unblocks the call, and tells the agent to remove the
  path and retry. It prints no supervisor path (FR-109).
- Custom and MCP tools are no longer blocked for mentioning
  supervisor state in prose. A string argument with whitespace, such
  as `checkpoint`'s `data` or `dispatch_review_runs`'s
  `review_context`, is checked as one whole path instead of being
  split into path tokens. Shell-style keys (`command`, `cmd`,
  `script`, `args`, ...), values without whitespace, bash, and the
  builtin tools keep the full check (FR-110).

## [2.14.0] - 2026-11-19

### Added

- The auditor is told which tool arguments another plugin filled in
  (for example the research harness's `topic:<slug>` tag, Dewey
  `tag`/`source_id`, or a default `grep`/`glob` path), so it no longer
  flags them as the agent's deviations. Plugins publish them per
  callID on their shared state; README 4.8 documents the contract
  (FR-106).

### Fixed

- The protected-state check no longer blocks paths with a wildcard
  directory segment, such as `glob` with `**/*.md` or `cat src/*/x.ts`,
  as touching `approvals.json`. A wildcard now stands for a protected
  file name only as the path's last segment (FR-107).

## [2.13.0] - 2026-11-19

### Fixed

- Two copies of the plugin loaded for one project (an npm entry in
  the global config plus a local path in the project config) no
  longer audit each other's auditor side sessions. That loop
  created thousands of stuck `supervisor-audit @ ...` sessions and
  froze the supervised session. Side-session suppression is now
  shared by every copy in the process, and any session titled
  `supervisor-audit @` or `supervisor-repair @` is skipped, whichever
  copy or version made it (FR-099).
- Auditor and repair side sessions run with every tool disabled
  (FR-100).
- The auditor prompt times out after 180 s; the side session is
  aborted and deleted and the audit fails open (FR-101).
- At most 4 auditor side sessions run at once per process; an audit
  over the cap fails open without creating a session (FR-102).

- Tool-arg repair keeps argument keys it had no reason to change.
  A plugin whose `tool.execute.before` hook ran first and added keys
  (for example `source_id`, `tags`, `tag`) no longer loses them when
  the supervisor rebuilds malformed arguments (FR-104).

### Added

- The side-session registry,
  `globalThis[Symbol.for('opencode-agent-supervisor.shared-state')].sideSessionIds`,
  is a documented cross-plugin contract: other plugins can use it to
  skip supervisor audit and repair sessions (README 4.8, FR-105).
- A warning when a second copy of the plugin starts for a directory
  another copy already supervises (FR-103).

- README docs for the gaps the docs issues called out (#42, #50,
  #61, #62, #63, #67, #71):
  - Troubleshooting (Section 9.1): a run that stopped on a text
    tool call, and 1.x variables ignored after upgrading.
  - Worked examples: an external access request, a covered trace
    wait.
  - A grants file cookbook and a table of the spellings a
    directive glob catches.
  - Why subagents are corrected at the `task` boundary.
  - What external access detection, the reward-hacking scan, and
    guard profiles still miss.

## [2.12.0] - 2026-11-15

### Added

- Subagent text tool-call recovery (FR-096..FR-098, #65): a
  subagent whose final turn wrote a tool call as text is now
  corrected before its parent sees the result. When a foreground
  `task` call completes, the supervisor checks the subagent's last
  turn, prompts it synchronously with the correction under its own
  agent and model (bounded by `textToolCall.maxPerSession` in a
  row), and hands the parent the corrected final text. If the call
  is still text at the bound, the parent's result carries a note
  that it never ran. Background tasks are left alone. Previously
  subagent detections were only logged (FR-093, modified).

## [2.11.0] - 2026-11-15

### Added

- Text tool-call recovery (FR-090..FR-095, #65), on by default: when
  a session goes idle and its last assistant turn wrote a call to a
  registered tool as text (`<invoke name="…">`, `<function_calls>`,
  `<tool_call>`, or a bare `{"name": …, "arguments": …}` object)
  with no tool part after it, the supervisor steers the session with
  one synthetic message asking for the real call. Code blocks and
  inline code are ignored. At most `textToolCall.maxPerSession`
  corrections in a row (default 2; a clean turn or a typed message
  resets it); at the bound the session stays idle with a warning.
  Subagent sessions are logged, not corrected. Knobs:
  `textToolCall.enabled` / `OPENCODE_SUPERVISOR_TEXT_TOOL_CALL` and
  `textToolCall.maxPerSession` /
  `OPENCODE_SUPERVISOR_TEXT_TOOL_CALL_MAX`.

## [2.10.0] - 2026-11-14

### Added

- Legacy environment-variable warning (FR-076, #8): when any 1.x
  `OPENCODE_AUDITOR_*` variable is set, the plugin logs one warning
  at load naming each one with its `OPENCODE_SUPERVISOR_*`
  replacement (`OPENCODE_AUDITOR_ENDPOINT` is named as removed).
  Values are never read or logged; the 2.0.0 no-alias contract
  (FR-019) is unchanged, and a regression test now pins it. A stale
  `OPENCODE_AUDITOR_BLOCK_REWARD_HACKING=false` no longer re-arms
  the tool guard silently.
- Mode-scoped external access supervision (FR-080..FR-089, #45), off
  by default (`externalAccess: { enabled: false, readPolicy: "allow" }`,
  env `OPENCODE_SUPERVISOR_EXTERNAL_ACCESS` and
  `OPENCODE_SUPERVISOR_EXTERNAL_ACCESS_READ_POLICY`). When enabled,
  tool calls naming paths outside the project root (lexical
  detection: `~`, `$HOME`, relative and `../` resolution) are gated
  by access class: writes — bash included — need an engineer grant,
  reads pass unless `readPolicy: "gate"`. Grants come from the new
  sixth console tool `request_access`, which returns a plugin-worded
  `question` for the agent to relay (the engineer answers *Allow
  once*, *Allow for this session*, or *Deny*; session grants carry
  into subagents, once grants are spent by one call), or from
  `.opencode/supervisor/external-access.json` (`{path, mode, note?,
  expires?}`, read fresh per gated call, fail closed, protected from
  the agent). A read grant never covers a write; the agent cannot
  self-grant. The memo shows grants and pending requests; under
  `lockGuards`, lower tiers cannot disable the gate or relax a global
  `readPolicy: "gate"`.

### Fixed

- Directive path globs match the spellings agents use (FR-079, #55,
  from #17): `forbidPath` and `when` path globs now match the whole
  path or any part after a `/`, so `./secrets/token`,
  `~/secrets/token`, and `/home/dev/proj/secrets/token` all match
  `secrets/**`, and paths nested in array or object arguments
  (`edits[0].filePath`) are checked too. Before, those spellings
  walked past a directory-scoped forbid. A glob that starts with `/`
  still matches whole absolute paths only.
- `remind_me` and `report` no longer claim success when their cap is
  0 (FR-077, #55, from #13 and #22): they say reminders or reports
  are disabled and store nothing, and `remind_me` no longer uses up
  a reminder id. `buildMemo` fills a missing or non-numeric cap with
  its default, so JavaScript callers passing an older `MemoLimits`
  object without `maxReminders` / `maxReports` stay bounded.
- `request_audit` caps its focus at 2000 characters, like report text
  (FR-078, #55, from #22), before the auditor prompt, the verified
  trace, or the result see it; the result notes a truncation.

### Changed

- At most 25 directive files are read (FR-079); files past that are
  never parsed and produce one warning instead of one per file.
- The startup identity log line names each loaded directive and its
  source, for example `directives: 2 [no-secrets (no-secrets.md),
  prefer-bun (options)]`, instead of only a count (FR-079, from #17).
- Code hygiene from the #9, #13, #17, and #22 review councils, with
  no behavior change: one `PLUGIN_ID` constant (`src/plugin-id.ts`);
  `SolvedItem`, `CritiqueRecord`, and one `takeMostRecent` helper in
  `src/records.ts`, which breaks the `memo.ts` / `console.ts` import
  cycle; one generic directive rule normalizer and a shared parse
  step; trigger globs compiled once at startup; truncation notes
  built from the length constants; `recall` reads state without
  creating it; shared test helpers moved to `test/mocks.ts`.

## [2.9.1] - 2026-11-13

### Changed

- First release published by GitHub Actions through npm trusted
  publishing, with provenance; it validates the trusted publisher.
  2.9.0 was published by hand from 3b7dad3, which has no tag. The
  plugin code is unchanged from 2.9.0.

## [2.9.0] - 2026-11-13

### Added

- npm distribution as `opencode-agent-supervisor` (the npm name
  `opencode-supervisor` belongs to an unrelated package): install with
  `opencode plugin opencode-agent-supervisor@2.9.0 --global`, or
  commit the pinned entry to a project's `opencode.json` for a team.
  The package ships the TypeScript sources (`exports["./server"]`),
  declares `engines.opencode: ">=1.19.0"`, and takes
  `@opencode-ai/plugin` as a peer dependency. The README's Quickstart
  covers team installs, pinning (OpenCode never refreshes a cached
  `@latest`), running from a clone, and releasing.
- CI (typecheck, Bun and Node tests, tarball check) and a Publish
  workflow that publishes when a `v<version>` tag matching
  `package.json` is pushed, through npm trusted publishing (OIDC, no
  token) with provenance.
- MIT `LICENSE` file (the license was declared but the file was missing).
- Task-scoped guard profiles (FR-072..FR-074, #48, #47): the supervisor
  records each session's slash command (`command.execute.before`, kept
  for that command's task — until the first human-typed message after
  the session goes idle), agent (latest user message), and parent
  session, and the global config file's `profiles` can grant a task —
  matched on `command` and/or `agent` — `traceCheck.exemptTools`:
  tool-name globs (for example `["dewey_*"]`) whose calls skip the
  file-path trace check. Subagent sessions inherit their ancestors'
  grants (up to 8 levels), so unattended dispatch that starts every
  session as one agent can still scope grants per command.
  Reward-hacking, directive, protected-state, and gate checks still
  apply, and an applied exemption logs once per profile and tool when
  it decided the call. Parent lookups run only for tools some profile
  could exempt; a failed lookup is retried after a backoff, not cached.
  Profiles only narrow: entries matching a file-mutating builtin
  (`bash`, `edit`, `write`, `patch`, `multiedit`, `apply_patch`, so
  `*` too), wildcard globs without an MCP server prefix (`*_file`),
  and unknown keys drop the profile with a warning, without
  rejecting the rest of the global file. `profiles` in the project
  config file or plugin options is ignored with a warning.
- Guard lock (FR-075, #48): `lockGuards: true` in the global config
  file makes `blockRewardHacking: false`,
  `requireStepReferenceInTools: false`, and `mode: "repair-only"`
  from the project config file or plugin options ineffective, with a
  warning — the guards cannot be turned off or unregistered from a
  committed project config. Guard-disabling environment variables
  are ignored under the lock too (per-directory env tools let a
  repository set them), a global file rejected for another key keeps
  the lock, and `XDG_CONFIG_HOME` cannot point around a lock in the
  home-directory file. The identity log line reports
  `lockGuards` and the profile names.

### Changed

- Dropped the unused `zod` dependency; pinned `bun-types`, added
  `typescript` and a `typecheck` script. Fixed the one type error in
  the plugin source (tool-arg repair evidence collection; no behavior
  change).

- Reward-hacking check scope (FR-071, #46): the markers (`--no-verify`,
  `.skip(`, `expect(true).toBe(true)`, `rm -rf tests`) are now looked
  for on execution surfaces only, so a mention is no longer a use.
  Bash stays scanned in full. Read-only builtins (`read`, `glob`,
  `grep`, `webfetch`, `websearch`) are not scanned. Other tools keep
  every non-content key scanned (custom and MCP key names fail
  closed), never scan `oldString` (removing a skip is no longer
  blocked), and scan `content` / `newString` unless the call has no
  file target or every target is a prose document (`.md`, `.mdx`,
  `.markdown`, `.txt`, `.rst`, `.adoc`). Writing about `--no-verify`
  in a note or Markdown page passes; writing it into a script, test,
  hook, workflow, or other non-prose file still blocks.
  Knowledge-curation sessions no longer need
  `blockRewardHacking: false`.

## [2.8.0] - 2026-11-01

### Added

- Trace-side pattern satisfaction (FR-069): a concrete file-path tool
  argument now passes the trace check when the verified reasoning trace
  carries a path-scoped pattern (at least one directory segment, e.g.
  `kb/topics/*.md`) whose compiled glob matches the argument's full path
  or a slash-boundary suffix of it, case-insensitively. Bulk workflows
  that reason in globs before batched writes no longer block on every
  concrete file. Bare filename globs (`*.md`) still cover nothing, and
  explicit full-path/basename matching is unchanged.
- Pending-audit-aware relief and reasons (FR-070): in-flight audits now
  register with the path tokens of the stripped step they are auditing.
  A trace block whose unmatched path is provably named by an in-flight
  audit (a covered wait) fails open on timeout against a separate
  per-session cap — `maxCoveredTimeoutFailOpens` (default 6, full
  precedence chain) — blocking past the cap with the still-unsettled
  audit named; uncovered timeouts keep charging `maxTimeoutFailOpens`.
  Trace-check block reasons are now honest about audit state: the plain
  reason names both corrective forms (explicit path/basename or a
  path-scoped pattern) and directs a retry after the audit settles
  rather than in the same turn, and a settled wait whose correction was
  audited but evicted says so instead of blaming absent reasoning.

### Changed

- `pendingAudits` session state is a `Map` from each audit continuation
  to the path tokens of the stripped step it audits (was a `Set` of
  promises).
- Agent-authored path patterns no longer compile to regular
  expressions at all. The shared matcher (`globPathMatches`) is a
  total, bounded dynamic-programming glob match — it cannot throw
  on adversarial spellings (an unterminated character class such
  as `src/[\].md` used to crash the compiler into the hook's
  fail-open path) and runs in O(pattern × subject) instead of
  catastrophic backtracking. Both sides are capped (pattern over
  512 characters or more than 32 wildcards; full-path matches
  reject subjects over 512 characters, suffix matches may match
  via a slash-boundary suffix within that cap) and every match in
  one guard call — DP cells and per-pair scan work alike —
  shares a 4M-cell aggregate work budget that fails closed when
  exhausted, so agent-authored pattern counts cannot multiply
  the work. A rejected *call* pattern names the complexity bounds
  in its block reason, and an exhausted budget gets its own
  distinct block reason naming the exhaustion; rejected
  trace-side patterns and over-cap subjects match nothing
  (review hardening, iterations 1-4).
  Engineer-authored directive globs are unchanged.
- Protected-state matching now fails toward blocking on over-long
  glob segments: a glob-bearing segment over 4096 characters is
  treated as a match for the protected supervisor paths rather
  than a non-match, so an absurd segment cannot slip past the
  protected-state check (review iteration 3).
- `extractPathTokens` deduplication is now Set-backed (was
  `Array.includes`), O(n²) → O(n) in token count — adversarial
  reasoning parts carrying tens of thousands of distinct path
  tokens no longer stall the event hook (review iteration 3).
- API stability: `pendingAudits` (Set → Map) and the new required
  `HookConfig.maxCoveredTimeoutFailOpens` field ship on this
  minor bump; both are plugin-internal surfaces — OpenCode loads
  `index.ts` directly and configuration flows through opencode
  plugin options, so there are no programmatic consumers of
  either shape.

Spec deltas: `openspec/changes/close-trace-check-corrective-loop/`
(base synced to `openspec/specs/trace-check/spec.md`).

## [2.7.0] - 2026-10-31

### Added

- Tool-arg repair: malformed tool-call arguments are repaired before the
  tool executes. Models occasionally emit structurally broken arguments —
  `{"questions": null}` where an array belongs, JSON-stringified arrays
  and objects, or one question call's fragments split across separate
  array elements — and OpenCode's schema error alone burns turns on
  retry loops. The `tool.execute.before` hook now validates arguments
  against the tool's JSON schema (fetched per provider/model from the
  host's tool list, cached per identity), applies deterministic repairs
  first (parse stringified values, extract embedded JSON, wrap single
  objects in arrays, merge fragment runs, drop null optionals — each
  gated by re-validation), and only then asks a repair model in a
  dedicated side session, with the calling assistant message's reasoning
  text as evidence and a strict no-invention rule: values must be
  recovered verbatim or the call is declared unrepairable. Repaired
  arguments merge in place, so the guard, the recorded tool-part input,
  and execution all see one object; repair never throws, and every
  failure path leaves the original arguments to fail normally.
- `mode` configuration: `full` (default, everything) or `repair-only` —
  the supervision hooks (reasoning audit, tool guard, memo, agent
  console) stay unregistered so the plugin runs purely as an argument
  repair pass. Settable through `OPENCODE_SUPERVISOR_MODE`, the
  supervisor config files, and plugin options.
- `argRepair` configuration block: `enabled` (default `true`), `model`
  (defaults to the resolved auditor model, inheriting its derived
  host-model fallback), `tools` (default: the OpenCode builtin tool
  ids), `maxPerSession` (default 8), `timeoutMs` (default 15000).
  Environment override: `OPENCODE_SUPERVISOR_REPAIR_MODEL`.
- `repair` directive rule kind:
  `{"repair": [{"tool": "dewey_search"}]}` adds matching tools (name or
  glob) to the repair scope — the escape hatch for MCP and plugin tools
  outside the builtin default.

### Changed

- The identity log line now names the active mode.

50 new tests (353 total) pass under Bun and Node 22+.

## [2.6.0] - 2026-10-31

Spec deltas:
`openspec/changes/repair-trace-check-pipeline/specs/trace-check/spec.md`.

### Fixed

- The arithmetic invariant now evaluates an equation's full operand
  chain instead of only its last binary pair. `38+16+2=56` was
  checked as `16+2=56`, so every correct chained sum failed the
  audit and the entire reasoning part — with it, every file path
  the part mentioned — vanished from the verified trace. Chains
  evaluate with standard operator precedence (`2+3*4=14` passes,
  `2+3*4=20` fails), division by zero still declines to judge, and
  the critique quotes the whole stated expression. A step that
  fails a minor deterministic invariant now stays in the verified
  trace marked unpassed while its critique still steers — the
  trace is a path ledger, and one misstated tally no longer
  revokes the part's file reasoning; severe findings and
  peer-audit failures still evict, and review gates match only
  passed entries (#35; `openspec/changes/repair-trace-check-pipeline`).
- The tool guard's path tokenizer now recognizes wildcard- and
  variable-bearing tokens as patterns. `kb/topics/*.md` previously
  tokenized to nothing — a silent bypass that let routed batches
  through the trace check unexamined — `"$bdir/$id.md"` produced a
  phantom demand for `id.md`, and `.js` matched inside `.json`. A
  pattern token (glob metacharacters or shell variables) now passes
  when the verified trace references a satisfying path or the pattern
  spelling itself, and otherwise blocks naming the pattern with the
  corrective action; extension matches carry a trailing boundary so
  `config.json` tokenizes whole. The shared grammar lives in the new
  `src/path-tokens.ts` leaf module, so the guard and the stripper
  recognize the same tokens (#36; FR-066).
- The trace check now scans operational arguments only. A write whose
  `content` quoted a filename the verified trace never mentioned
  blocked as an unaudited touch — authored data is not an operation.
  For tools other than bash, values under the content keys
  (`content`, `oldString`, `newString`) are skipped while every other
  argument key, including custom and MCP names, stays scanned;
  bash command strings remain operational in full. The plugin's own
  console tools are exempt from the trace check, derived from the
  registered tool map so a future console tool is covered
  automatically — `request_audit` can no longer fence its own
  channel, and the reward-hacking check still applies to it (#33;
  FR-064, FR-065).
- The tool guard now waits for in-flight audits before blocking on
  the trace check. A same-turn tool call used to race the audit of
  the very reasoning that named its paths — the call saw the
  partial trace and blocked with a corrective instruction the agent
  had already followed. A trace block with an audit in flight now
  waits up to 10 seconds (`Promise.allSettled` raced against a
  timer cleared on every path; a rejected continuation counts as
  settled, is logged once, and never throws into the hook), then
  re-checks the settled trace; on timeout the call fails open —
  the live agent's progress outranks one unverified call — up to
  `maxTimeoutFailOpens` per session (default 3, env
  `OPENCODE_SUPERVISOR_MAX_TIMEOUT_FAIL_OPENS`), past which a
  timed-out wait blocks naming the still-unsettled audit. Passing
  calls, settled traces, the empty-trace allow, and reward-hacking
  and directive blocks never charge the wait (#34; FR-067).
- Path-bearing steps survive narrative stripping in `code_and_math`
  and `balanced`. Prose naming a file (*"I will update notes.md"*)
  was stripped before the audit, so the path never reached the
  verified trace and the guard's corrective instruction could not
  be followed — the loop was unclosable. A step carrying a
  path-like token (the shared `src/path-tokens.ts` grammar) now
  survives both modes with narrative-prefix removal intact;
  `strict` is unchanged. Wiring the stripper to the shared grammar
  also exposed and fixed a latent cursor-sharing hazard there: a
  module-level global regex leaked `lastIndex` between
  `hasPathToken` probes and `matchAll` extraction, silently
  shifting the guard's token offsets — the grammar now compiles per
  call site (#34; FR-068).

27 new tests (303 total) pass under Bun and Node 22+.

## [2.5.0] - 2026-10-30

### Fixed

- The supervisor no longer logs to stdout/stderr. Every diagnostic
  now routes to the OpenCode server log through the SDK client's
  `/log` endpoint (service tag `opencode-supervisor`), so
  `[supervisor]` lines no longer interleave with and corrupt the
  TUI. Delivery is fire-and-forget with absorbed rejections (a
  server listener that is not up yet at bootstrap loses only the
  line), warn/error entries dedupe per message so per-step
  fail-open loops cannot spray, and the identity line logs once at
  the first hook invocation (FR-052..FR-055;
  `openspec/changes/fix-supervisor-logging`).

### Changed

- No hardcoded auditor model. The `google/gemini-3.8-flash` default
  — a slug most hosts serve no provider for, which made every audit
  side session fail with `ProviderModelNotFoundError` and silently
  fail open — is gone. The auditor model now resolves per tier:
  environment (`OPENCODE_SUPERVISOR_MODEL`) → project
  `.opencode/supervisor/config.json` → plugin tuple `options.config`
  → global `${XDG_CONFIG_HOME:-~/.config}/opencode/supervisor/config.json`
  → the host's OpenCode `small_model`/`model`. With no model
  anywhere, the LLM audit tier is skipped — deterministic
  invariants, the tool guard, and the memo remain active — and one
  warning names the state. The auditor variant is optional and is
  omitted from the side-session prompt when unset (FR-056..FR-060).
- Memo delivery moved from `experimental.chat.system.transform`
  to `experimental.chat.messages.transform`: OpenCode 1.19.0
  discards system-transform payload mutations (the request is
  built from the pre-hook system array; verified by gateway wire
  capture, which also exonerated the gateway and the AI SDK
  chain). The memo now rides one trailing user message per user
  prompt — transform-time only, never persisted to the session,
  rebuilt fresh each turn — a payload shape wire-verified on the
  same build. Memo content, bounds, and configuration are
  unchanged; the dead system-transform registration was removed
  (keeping both would double-deliver on a fixed OpenCode build).
  Evidence and decision record:
  `openspec/changes/audit-supervisor/design.md` (FR-016).
- README overhauled: lede-first opening, a "what it catches" failure
  mode table, quickstart promoted to Section 3, a mermaid diagram of
  the supervision loop, and historical content (research origin, 1.x
  migration table, future directions) compressed into a bottom
  appendix. The shipped-roadmap section was removed — the feature list
  and this changelog own that history. Docs-only: no behavior changed;
  every configuration knob, tool, rule kind, and limitation remains
  documented (#28).
- The standalone skill (`skills/reasoning-auditor/skill.md`) tracks
  the middleware: 1.0.0 → 1.1.0, referencing the host's configured
  model instead of the retired `google/gemini-3.8-flash` slug. A
  specific auditor model can still be set through the skill
  frontmatter or the OpenCode config. Users who installed the skill
  standalone should re-copy it into
  `~/.config/opencode/skills/reasoning-auditor/` (README §8).

### Migration notes

- `resolveHookConfig`'s signature extended additively: session
  overrides keep their 2.4.0 position (first argument), and the new
  sources object (`{ project, global, options, derivedModel }`) is an
  optional second argument. Existing callers work unchanged.
- `createInvokeModel` accepts the logger as an optional third
  argument: two-argument callers keep working — side-session delete
  failures fall back to silence rather than throwing.
- The supervisor config files (`<project>/.opencode/supervisor/config.json`,
  `${XDG_CONFIG_HOME:-~/.config}/opencode/supervisor/config.json`)
  are read once per server start and are now agent-write-protected:
  supervised tool calls touching them — or the directives
  directory — are blocked, like the approvals file (supervised
  agents can no longer edit directive files either). Edit them as
  the engineer, then restart OpenCode to apply.
- `AuditConfig.auditorModel` is now `string | undefined` — the one
  type-visible change on the exported TypeScript surface. The release
  stays a minor: the plugin ships as source executed directly by the
  OpenCode host, so there are no compiled downstream type consumers
  (the consumer set is this repo's tests plus the host runtime, which
  passes config objects), and the runtime config surface is unchanged.

## [2.4.0] - 2026-10-26

Spec deltas:
`openspec/changes/directive-gates/specs/directive-gates/spec.md`,
`openspec/changes/directive-gates/specs/engineer-directives/spec.md`.

### Added

- `directive-gates` capability spec (FR-043..FR-048): the engineer
  console's defer-and-sign-off half — approval gates and review
  gates as new rule kinds on the existing directive fence and
  loader.
- Approval gate blocking (FR-043): `approve` rules
  (`id?`, `tool?`, `path?` glob, `pattern?` regex) hold matching
  tool calls with a block reason naming the directive, the gate
  key, and the exact approval instruction; matching follows
  `enforce` (FR-028) semantics.
- Approval records (FR-044): `.opencode/supervisor/approvals.json`
  — a JSON array of `{gate, note?, expires?}` (most recent 50
  kept) — is read fresh at each gated call, so approvals and
  revocations take effect on the next matching call with no
  restart; expired entries stop matching (expiry day inclusive).
- Fail-closed verification (FR-045): an unreadable or malformed
  approvals file blocks the gated call carrying the error, while
  an absent file means "not approved" and blocks with the
  instruction — in contrast to the load-time fail-open contract
  (FR-032).
- Grant logging (FR-046): each granted gate key logs once per
  session, naming directive, gate, and tool (constitution III
  observability: load, skip, block, trigger, approve).
- Review gates (FR-047): `review` rules (`path` glob) hold
  matching tool calls until the verified trace references the
  touched path — the peer auditor is the required reviewer and
  the `request_audit` tool can produce the sign-off immediately;
  review gates deliberately block on an empty trace.
- Gate rule parse hygiene (FR-048): approve/review rules share the
  directive fence validation, per-kind bound (10), warnings, and
  fail-open loading; advisory rendering never includes gate
  internals.
- Engineer-directives delta: the fence and `options.directives`
  tuple channel accept `approve` and `review` arrays alongside
  `enforce` and `when`.
- Anti-self-approval default (review round 1): tool calls from
  the supervised agent that touch the approvals file (any path
  whose basename is `approvals.json`) are blocked — the agent
  cannot self-approve a gate through its own tools.
- Approvals reads are size-bounded (64 KiB; larger files fail
  closed with the size error), every matching approve gate is
  evaluated (overlapping policies block on the first
  unapproved gate), and review-gate path matching survives
  trailing-slash argument spellings.

### Changed

- `tool.execute.before` evaluates gates after the guard verdict;
  the plugin's own agent-console tools are exempt from both gate
  kinds (gates guard the agent's effectors, not the supervision
  channel the block reasons point at — `request_audit` must stay
  reachable). The exemption set is derived from the registered
  tool map, not a hand-maintained list.

47 new tests (229 total) pass under Bun and Node 22+.

## [2.3.0] - 2026-10-25

Spec deltas:
`openspec/changes/supervisor-tools/specs/supervisor-tools/spec.md`.

### Added

- `supervisor-tools` capability spec (FR-033..FR-042): the agent
  console's second slice — recall, report, and on-demand audit.
- `recall` tool (FR-033): reads the full retained supervision state
  (`goal`, `reminders`, `solved`, `critiques`, or `all`), beyond the
  memo's recency caps; read-only, with actionable listings for
  unsupported section names.
- `report` tool (FR-034): records a self-reported event as one of four
  kinds (`blocker`, `deviation`, `outcome`, `note`) with reminder-grade
  text hygiene (whitespace rejection, 2000-character truncation) and an
  echoing tool result.
- Report storage bounds (FR-035): the most recent
  `memoLimits.maxReports` reports are kept (default 5;
  `OPENCODE_SUPERVISOR_MEMO_MAX_REPORTS`).
- `Agent reports:` memo section (FR-036) rendered between solved items
  and critiques, omitted when empty.
- `request_audit` tool (FR-037): runs a stated focus through the same
  pipeline as reasoning steps (narrative stripping, deterministic
  invariants, side-session peer audit); whitespace-only or
  narrative-only focus is rejected without invoking the audit.
- On-demand audit delivery (FR-038): failed audits return the critique
  in the tool result only — no steer, no interrupt, no regeneration
  budget consumption; passed focus joins the verified trace.
- On-demand audit bound (FR-039): `maxOnDemandAudits` per session
  (default 8; `OPENCODE_SUPERVISOR_MAX_ON_DEMAND_AUDITS`); the
  automatic audit loop is unaffected.
- Console-tool hardening (FR-040, FR-041): side sessions get inert
  results; malformed arguments yield actionable results, never thrown
  errors.
- Trust boundary (FR-042): self-reported report text is recorded and
  surfaced only — it never enters peer-audit prompts.

### Changed

- Storage is decoupled from render (design D3): solved-items and
  critique-log storage is bounded by retention constants (50 solved
  items, 30 critiques) instead of the memo render caps, so recall
  reaches further than the memo shows; memo output is unchanged.
- `MemoLimits` gained a required `maxReports` field (default 5) —
  code constructing `MemoLimits` literals must add it.
- Documentation: README §9's directive-glob limitation was rewritten to
  match 2.2.0 behavior (root-anchored, case-insensitive globs; a
  broader best-effort extractor than the verified-trace check;
  `**/`-prefixed globs for deeper or differently anchored spellings) —
  the prior text claimed the same extension set as the trace check.

32 new tests (182 total) pass under Bun and Node 22+.

## [2.2.0] - 2026-10-25

Spec deltas:
`openspec/changes/engineer-directives/specs/engineer-directives/spec.md`.

### Added

- `engineer-directives` capability spec (FR-026..FR-032): the
  engineer console — the second console on the supervision plane.
- Directive sources (FR-026): `.opencode/supervisor/directives/*.md`
  files from the project directory (markdown advisory body plus a
  fenced `supervisor` JSON rules block) merged with
  `options.directives` passed through tuple plugin registration
  (`[path, options]`). Files load in sorted filename order; no
  sources means 2.1.0 behavior.
- Enforcement rules (FR-028): `forbidPath` globs and `forbidPattern`
  regexes block matching tool calls before execution through the
  tool guard (between the reward-hacking and trace checks). Block
  reasons name the directive id, the match, and the advisory text.
  An empty rule set never blocks.
- Trigger rules (FR-029): directives with `when` rules (tool name or
  argument-path glob) surface in the memo just-in-time after a
  matching tool call — blocked calls still trigger. Unconditioned
  directives ride the memo always.
- `Directives:` memo section (FR-030) rendered between the goal and
  the reminders, bounded by a fixed aggregate render budget.
- Auditor prompt extension (FR-031): the peer audit receives the
  directive advisory text and flags steps that violate it.
- Fixed bounds with fail-open loading (FR-032): 20 directives, 1000
  characters of advisory text per directive, 10 rules of each kind
  per directive, 4000-character aggregate render budget. Malformed
  files and invalid rules are skipped with a warning.

### Changed

- `server` now accepts the plugin options parameter
  (`server(input, options)`); registering via a tuple
  (`[path, options]`) passes `options.directives`.
- `verifyToolIntent` accepts an optional compiled-enforcement
  argument; `runPeerAudit` an optional directives-text argument —
  both optional, prior call sites unchanged.

40 new tests (137 total) pass under Bun and Node 22+.

## [2.1.0] - 2026-10-25

Spec deltas:
`openspec/changes/agent-reminders/specs/agent-reminders/spec.md`.

### Added

- `agent-reminders` capability spec (FR-020..FR-025): the agent
  console's first slice is now a spec'd requirement surface.
- `remind_me` / `forget_reminder` tools registered on the plugin hook
  map (`Hooks.tool`) — the primary agent can store durable reminders
  (dead ends, environment quirks, decisions, user constraints) and
  clear them by id. Tool descriptions are meta-prompts telling the
  agent when to use them; results echo the stored text, so a reminder
  survives gateway memo drops. Supervisor side sessions get inert
  results and never write state (FR-024).
- `Reminders:` section in the supervisor memo — reminders ride the
  memo each turn (surviving context compaction), most recent last,
  bounded by the new `memoLimits.maxReminders`.
- `OPENCODE_SUPERVISOR_MEMO_MAX_REMINDERS` (default 10) configuration
  knob, resolved session plugin config → environment → default
  (FR-023).
- Text hygiene on reminder storage: whitespace-only text is rejected
  with an actionable message; text over 2000 characters is truncated
  and the result says so (FR-025).
- 22 new tests in `test/reminders.test.ts` (module, memo integration,
  and tool layer); the full suite passes 97 under Bun and Node.

### Changed

- `MemoLimits` (exported from `src/memo.ts`) gains a required
  `maxReminders` field — a typed-surface change for direct consumers
  of the module API (the plugin's own call sites were updated in this
  change; `MemoInput.reminders` stays optional).

## [2.0.0] - 2026-10-25

Spec deltas: `openspec/changes/rebrand-supervisor/specs/supervisor-config/spec.md`.

### Added

- `supervisor-config` capability spec: the plugin identity and
  configuration surface (id, version, `OPENCODE_SUPERVISOR_*`
  variables, clean-break migration contract) are now spec'd
  requirements (FR-018, FR-019).

### Changed

- **BREAKING**: renamed the plugin from `opencode-reasoning-audit`
  to `opencode-supervisor` — plugin id, session config key, package
  name, and GitHub repository (old URLs redirect). The project is
  growing from a reasoning auditor into a supervision plane (agent
  self-serve tools and engineer directives on the roadmap); the
  rename lands before those surfaces so nothing ships under the old
  name.
- **BREAKING**: renamed every configuration environment variable
  from the `OPENCODE_AUDITOR_` prefix to `OPENCODE_SUPERVISOR_` —
  see the migration table in README Section 6.2:
  `OPENCODE_AUDITOR_MODEL` → `OPENCODE_SUPERVISOR_MODEL`,
  `OPENCODE_AUDITOR_VARIANT` → `OPENCODE_SUPERVISOR_VARIANT`,
  `OPENCODE_AUDITOR_MAX_REGENERATIONS` →
  `OPENCODE_SUPERVISOR_MAX_REGENERATIONS`,
  `OPENCODE_AUDITOR_STRIP_MODE` → `OPENCODE_SUPERVISOR_STRIP_MODE`,
  `OPENCODE_AUDITOR_BLOCK_REWARD_HACKING` →
  `OPENCODE_SUPERVISOR_BLOCK_REWARD_HACKING`,
  `OPENCODE_AUDITOR_REQUIRE_STEP_REFERENCE_IN_TOOLS` →
  `OPENCODE_SUPERVISOR_REQUIRE_STEP_REFERENCE_IN_TOOLS`,
  `OPENCODE_AUDITOR_MEMO_MAX_SOLVED_ITEMS` →
  `OPENCODE_SUPERVISOR_MEMO_MAX_SOLVED_ITEMS`,
  `OPENCODE_AUDITOR_MEMO_MAX_CRITIQUES` →
  `OPENCODE_SUPERVISOR_MEMO_MAX_CRITIQUES`. 1.x names are not read
  as aliases.
- User-visible message prefix `[reasoning-audit]` → `[supervisor]`;
  the auditor side session is titled `supervisor-audit @ …`.
- README rewritten around the supervision identity with a migration
  table; no behavior changed — test assertions updated only for
  renamed identifiers (task 1.3); all 75 pass under Bun and Node.

## [1.0.0] - 2026-10-25

Spec deltas: `openspec/changes/audit-supervisor/specs/reasoning-audit/spec.md`,
`openspec/changes/audit-supervisor/specs/tool-guard/spec.md`,
`openspec/changes/audit-supervisor/specs/supervisor-memo/spec.md`.

### Added

- Rebuilt the plugin onto the real `@opencode-ai/plugin` Hooks API
  (`event`, `chat.message`, `tool.execute.before`,
  `tool.execute.after`, `experimental.chat.system.transform`) — the
  plugin now actually loads; the previous entry targeted nonexistent
  OpenCode APIs and never registered.
- Reasoning audit with critique delivery: a failed audit steers the
  session with a corrective prompt; severe findings interrupt the
  session first. The whole intervention — the severe interrupt and
  every delivered critique — is bounded by `maxRegenerations` per
  session.
- Tool guard with actionable blocks: reward-hacking tool calls are
  blocked before execution with a reason the model can act on; file
  paths absent from the verified reasoning trace are blocked, and an
  empty trace never blocks.
- Supervisor memo: the session goal, recently solved items, and recent
  critiques are appended to the system prompt before each model call.
- Severity classification (`minor` | `severe`) on audit outcomes, with
  the session goal passed to the audit prompt for scope-drift findings.
- Configuration knobs for the new behavior — `maxRegenerations`,
  `stripMode`, `blockRewardHacking`, `requireStepReferenceInTools`,
  and `memoLimits` — resolved session plugin config → environment →
  defaults.

### Changed

- Peer audits run in a dedicated auditor side session driven by the
  OpenCode client (`session.prompt`); audit traffic never enters the
  supervised conversation, and auditor errors fail open.
- Registration and configuration documentation corrected to the real
  mechanisms (the OpenCode `plugin` config array, the
  `opencode plugin` command, and the `OPENCODE_AUDITOR_*` variables);
  the previously documented install command never existed in any
  published version of its tool.

### Removed

- **BREAKING**: `OPENCODE_AUDITOR_ENDPOINT` — the HTTP auditor
  fallback no longer exists; audits run only through the auditor side
  session.
- **BREAKING**: the middleware surface built on the nonexistent
  `onMessageUpdated` / `onToolExecute` lifecycle hooks, including the
  `session.injectMessage` / `session.regenerate` repair loop —
  replaced by the Hooks API surface above.
- The orphaned `injectRole` configuration knob. It was declared on
  `AuditConfig`, defaulted in `pluginConfig`, and carried through the
  fixtures, but no code ever read it — removing it changes no
  behavior.
