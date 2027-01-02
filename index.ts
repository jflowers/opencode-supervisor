/**
 * opencode-supervisor — OpenCode Process Supervision hook layer
 *
 * Thin `@opencode-ai/plugin` module (design D1): `server(input,
 * options)` returns hooks that observe completed reasoning parts
 * (`event`), capture the session goal (`chat.message`), guard tool
 * execution (`tool.execute.before` / `tool.execute.after`), offer
 * the agent self-serve reminder tools (`tool`, FR-020/FR-021),
 * the agent console's second slice — recall, report, and
 * on-demand audit tools (`tool`, FR-033..FR-041),
 * load and enforce engineer directives (FR-026..FR-032), gate tool
 * calls outside the project root on engineer-mediated grants when
 * external-access supervision is enabled (FR-080..FR-089), and inject
 * the supervision memo (`experimental.chat.messages.transform`; FR-016
 * moved off `experimental.chat.system.transform` — OpenCode 1.19.0
 * discards system-transform payload mutations, so the memo rides a
 * transform-time user message instead). All
 * audit logic lives in the pure `src/` modules; this file owns the
 * per-session state (design D4), config resolution (session plugin
 * config → environment → `pluginConfig` defaults), the D2
 * `invokeModel` adapter that drives a dedicated auditor side session
 * through `input.client.session.prompt` — never the supervised
 * conversation (FR-004) — and the fail-open directive loader
 * (FR-032). Supervision fails open (FR-005): no hook path may
 * crash or stall the supervised session, except the tool guard's
 * deliberate block throw (spike 1.3).
 *
 * Runtime: Bun / TypeScript. Entry: default export spreads the v2
 * `Plugin.define({ id, setup })` shape from `@opencode/plugin`
 * (FR-124, design D1) beside `server`, so one artifact loads on
 * OpenCode v1 (>=1.18.29, which calls `server()`) and v2 (which calls
 * `setup`).
 *
 * FR-131 audit (support-opencode-v1-and-v2-from-one-pack, task 4.1):
 * `index.ts` and `src/` contain no Bun-only APIs — no `Bun` global,
 * no `bun`-scheme import — and `grep -R "Bun\." index.ts src/` returns
 * no matches. Beyond universal JS built-ins the external surface is
 * Node-standard modules (`node:fs`, `node:path`, `node:os`), the
 * `Buffer`, `setTimeout`, and `import.meta.url` globals, and the two
 * pinned SDKs (`@opencode-ai/plugin`, `@opencode/plugin`). The one v2
 * portability question, `fs.constants.O_NONBLOCK` in `readBoundedFile`,
 * is resolved (design D6 / task 4.2, FR-131): a runtime probe tries the
 * flag and, where the runtime has none, falls back to a bounded
 * open-stat-read that keeps the byte bound and error-value contract.
 */

import fs from 'node:fs';
import { homedir, userInfo } from 'node:os';
import path from 'node:path';
import { tool, type Hooks, type PluginInput, type PluginModule, type PluginOptions, type ToolDefinition } from '@opencode-ai/plugin';
import { Plugin } from '@opencode/plugin';
import {
  DEFAULT_ARG_REPAIR,
  isPlainObject,
  mergeArgsInPlace,
  repairToolArgs,
  SUPERVISOR_MODES,
  type ArgRepairConfig,
  type RepairInvoker,
  type SupervisorMode,
} from './src/arg-repair.ts';
import {
  AUDIT_DETAIL_COUNT,
  AUDIT_PROGRESS_CAP,
  AUDIT_USER_MESSAGES_CAP,
  excerptToolOutput,
  outcomeRecordsStep,
  renderLaterUserMessages,
  renderSessionProgress,
  resolveAuditorConfig,
  runPeerAudit,
  traceEntry,
  type AuditConfig,
  type AuditSeverity,
  type InvokeModel,
  type VerifiedTraceEntry,
} from './src/auditor.ts';
import { stripNarrative } from './src/stripper.ts';
import { extractPathTokens } from './src/path-tokens.ts';
import { injectedArgsForSession, renderInjectedArgs } from './src/plugin-injected.ts';
import {
  checkProtectedState,
  createGlobBudget,
  isTokenCovered,
  verifyToolIntent,
  type ToolVerificationResult
} from './src/tool-guard.ts';
import {
  buildMemo,
  DEFAULT_MEMO_LIMITS,
  type CritiqueRecord,
  type MemoLimits,
  type SolvedItem
} from './src/memo.ts';
import {
  addReport,
  CRITIQUE_RETENTION_CAP,
  MAX_AUDIT_FOCUS,
  MAX_REPORT_TEXT,
  prepareAuditFocus,
  prepareReportText,
  renderRecall,
  REPORT_KINDS,
  SOLVED_RETENTION_CAP,
  type AgentReport,
  type ReportKind
} from './src/console.ts';
import {
  addReminder,
  clearReminder,
  MAX_REMINDER_TEXT_LENGTH,
  prepareReminderText,
  type Reminder,
} from './src/reminders.ts';
import {
  activeDirectives,
  compileEnforcement,
  compileRepairTools,
  compileTriggers,
  describeDirectiveSources,
  extractDirectivePaths,
  extractPolicyPaths,
  matchRepairTools,
  matchTriggers,
  MAX_DIRECTIVE_FILES,
  MAX_DIRECTIVES,
  parseDirectives,
  parseOptionsDirectives,
  renderDirectivesAdvisory,
  type Directive,
} from './src/directives.ts';
import {
  compileGates,
  evaluateApproveGate,
  evaluateReviewGates,
  matchApproveGates,
  MAX_APPROVALS_FILE_BYTES,
  parseApprovals,
  type ApprovalRecord,
} from './src/gates.ts';
import {
  MAX_CONFIG_FILE_BYTES,
  detectLegacyEnvNames,
  legacyEnvWarning,
  parseSupervisorConfigFile,
  validateSupervisorConfig,
  type ParsedSupervisorConfig,
  type SupervisorFileConfig,
} from './src/config-file.ts';
import { createPluginLogger, silentPluginLogger, type PluginLogger } from './src/plugin-log.ts';
import { PLUGIN_ID } from './src/plugin-id.ts';
import {
  DEFAULT_TEXT_TOOL_CALL,
  assessLastTurn,
  lastTextOf,
  parseTaskResult,
  replaceTaskResult,
  subagentTextToolCallNote,
  textToolCallMessage,
  type TextToolCall,
  type TextToolCallConfig,
  type TurnMessage,
} from './src/text-tool-call.ts';
import {
  LOCKED_CAP_KEYS,
  lockBaseline,
  lockRejectsCap,
  lockRejectsStripMode,
  MAX_PROFILE_ANCESTRY,
  normalizeCommand,
  sanitizeNonGlobalTier,
  toolMayBeExempt,
  traceExemption,
  type SessionContext,
} from './src/guard-profiles.ts';
import {
  accessNeedsGrant,
  accessQuestionText,
  appendRecent,
  buildAccessQuestion,
  classifyToolAccess,
  decideExternalAccess,
  DEFAULT_EXTERNAL_ACCESS,
  EXTERNAL_GRANTS_FILE,
  findExternalPaths,
  gateEvaluatesCall,
  grantCovers,
  grantFileRecord,
  matchQuestionReplies,
  MAX_EXTERNAL_GRANTS_FILE_BYTES,
  MAX_PENDING_ACCESS_REQUESTS,
  MAX_SESSION_GRANTS,
  parseExternalGrants,
  prepareAccessRequest,
  READ_POLICIES,
  renderExternalAccess,
  type AccessRequest,
  type ExternalAccessConfig,
  type ExternalGrant,
  type PathContext,
  type ReadPolicy,
} from './src/external-access.ts';

// ── Configuration (session plugin config → environment → defaults) ──

/** Environment names for the hook-layer knobs, following the OPENCODE_SUPERVISOR_* convention. */
const ENV_MAX_REGENERATIONS = 'OPENCODE_SUPERVISOR_MAX_REGENERATIONS';
const ENV_STRIP_MODE = 'OPENCODE_SUPERVISOR_STRIP_MODE';
const ENV_BLOCK_REWARD_HACKING = 'OPENCODE_SUPERVISOR_BLOCK_REWARD_HACKING';
const ENV_REQUIRE_STEP_REFERENCE = 'OPENCODE_SUPERVISOR_REQUIRE_STEP_REFERENCE_IN_TOOLS';
const ENV_MEMO_MAX_SOLVED_ITEMS = 'OPENCODE_SUPERVISOR_MEMO_MAX_SOLVED_ITEMS';
const ENV_MEMO_MAX_CRITIQUES = 'OPENCODE_SUPERVISOR_MEMO_MAX_CRITIQUES';
const ENV_MEMO_MAX_REMINDERS = 'OPENCODE_SUPERVISOR_MEMO_MAX_REMINDERS';
const ENV_MEMO_MAX_REPORTS = 'OPENCODE_SUPERVISOR_MEMO_MAX_REPORTS';
const ENV_MAX_ON_DEMAND_AUDITS = 'OPENCODE_SUPERVISOR_MAX_ON_DEMAND_AUDITS';
const ENV_MAX_TIMEOUT_FAIL_OPENS = 'OPENCODE_SUPERVISOR_MAX_TIMEOUT_FAIL_OPENS';
const ENV_MAX_COVERED_TIMEOUT_FAIL_OPENS = 'OPENCODE_SUPERVISOR_MAX_COVERED_TIMEOUT_FAIL_OPENS';
const ENV_MODE = 'OPENCODE_SUPERVISOR_MODE';
const ENV_AUDITOR_MODEL = 'OPENCODE_SUPERVISOR_MODEL';
const ENV_AUDITOR_VARIANT = 'OPENCODE_SUPERVISOR_VARIANT';
const ENV_REPAIR_MODEL = 'OPENCODE_SUPERVISOR_REPAIR_MODEL';
const ENV_EXTERNAL_ACCESS = 'OPENCODE_SUPERVISOR_EXTERNAL_ACCESS';
const ENV_EXTERNAL_ACCESS_READ_POLICY = 'OPENCODE_SUPERVISOR_EXTERNAL_ACCESS_READ_POLICY';
const ENV_TEXT_TOOL_CALL = 'OPENCODE_SUPERVISOR_TEXT_TOOL_CALL';
const ENV_TEXT_TOOL_CALL_MAX = 'OPENCODE_SUPERVISOR_TEXT_TOOL_CALL_MAX';

/**
 * Hook-layer configuration: the auditor's `AuditConfig` plus the memo
 * bounds (FR-017). Resolved per use by `resolveHookConfig` with the
 * precedence session plugin config → environment → project file →
 * plugin options → global file → derived model (auditorModel only) →
 * `pluginConfig` defaults (FR-056).
 */
export interface HookConfig extends AuditConfig {
  /** Caps on memo solved items, critiques, reminders, and reports (FR-017, FR-023, FR-035/FR-036). */
  memoLimits: MemoLimits;
  /** Per-session cap on on-demand audits requested through the request_audit tool (FR-039). */
  maxOnDemandAudits: number;
  /** Per-session cap on trace-check timeout fail-opens (FR-067, design D8): past it, a timed-out wait blocks. */
  maxTimeoutFailOpens: number;
  /** Per-session cap on covered timeout fail-opens (FR-070, design D4): waits whose blocked token an in-flight audit names. */
  maxCoveredTimeoutFailOpens: number;
  /** Supervisor mode: 'full' (everything) or 'repair-only' (tool-arg repair only). */
  mode: SupervisorMode;
  /** Tool-argument repair configuration (deterministic first, model tier second). */
  argRepair: ArgRepairConfig;
  /** External-access supervision (FR-088): off by default; reads pass unless `readPolicy: 'gate'`. */
  externalAccess: ExternalAccessConfig;
  /** Text tool-call recovery (FR-090..FR-095): on by default, bounded corrections in a row. */
  textToolCall: TextToolCallConfig;
}

/**
 * Plugin defaults — the lowest precedence tier. No auditor model or
 * variant default exists (FR-059): the auditor resolves from the
 * environment, the config files, the tuple options, or the derived
 * OpenCode model (FR-056), and with none set the LLM audit tier is
 * skipped entirely (FR-060). The v0 HTTP-endpoint auditor fallback
 * is gone: audits run only through the side session (D2).
 */
export const pluginConfig: HookConfig = {
  stripMode: 'code_and_math',
  maxRegenerations: 2,
  blockRewardHacking: true,
  requireStepReferenceInTools: true,
  memoLimits: { ...DEFAULT_MEMO_LIMITS },
  maxOnDemandAudits: 8,
  maxTimeoutFailOpens: 3,
  maxCoveredTimeoutFailOpens: 6,
  mode: 'full',
  argRepair: { ...DEFAULT_ARG_REPAIR, tools: [...DEFAULT_ARG_REPAIR.tools] },
  externalAccess: { ...DEFAULT_EXTERNAL_ACCESS },
  textToolCall: { ...DEFAULT_TEXT_TOOL_CALL },
};

/**
 * Plugin version for the module-identity log line (review finding #20), so
 * runtime logs identify the loaded build. Read from the package.json next to
 * this file: the release sets its version from the tag (main holds
 * 0.0.0-development), so a constant here would go stale.
 */
export const PLUGIN_VERSION: string = (
  JSON.parse(fs.readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as {
    version: string;
  }
).version;

/**
 * Log-identity state (FR-055): the module-identity line is emitted
 * once per process, at the first hook-time config resolution. Held
 * in an exported object so tests can reset the once-flags between
 * harnesses (each test server re-registers the plugin).
 */
export const logIdentityState = {
  /** True once the identity line has been emitted. */
  identityLogged: false,
  /** True once the identity line has said the auditor is absent; a later-resolving model announces itself (review round 1). */
  identitySaidNoModel: false,
};

/**
 * Trace-await state (FR-067, design D8): the bounded wait's timeout,
 * in milliseconds. Held in exported mutable state — the
 * `logIdentityState` precedent — so the timeout tests run in
 * milliseconds, not ten seconds. The bound is 10 seconds because a
 * small-model side-session round trip is seconds; the derived-lookup
 * precedent budgets 5 s for a cheap GET, and an LLM call needs more.
 */
export const traceAwaitState = { timeoutMs: 10_000 };

/** Session shape carrying plugin config overrides — the same key `resolveAuditorConfig` reads, so one override object governs the whole plugin. */
const PLUGIN_CONFIG_KEY = PLUGIN_ID;

interface SessionWithPluginConfig {
  config?: { plugins?: Record<string, unknown> };
}

function sessionOverrides(session?: SessionWithPluginConfig): Record<string, unknown> {
  const overrides = session?.config?.plugins?.[PLUGIN_CONFIG_KEY];
  return typeof overrides === 'object' && overrides !== null ? (overrides as Record<string, unknown>) : {};
}

function memoLimitOverrides(value: unknown): Partial<MemoLimits> {
  return typeof value === 'object' && value !== null ? (value as Partial<MemoLimits>) : {};
}

function envText(name: string): string | undefined {
  const raw = typeof process !== 'undefined' ? process.env?.[name] : undefined;
  return raw === undefined || raw === '' ? undefined : raw;
}

/** Non-negative finite numbers only; anything else falls through (fail-open). */
function envNumber(name: string): number | undefined {
  const parsed = Number(envText(name));
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : undefined;
}

function envBoolean(name: string): boolean | undefined {
  const raw = envText(name);
  return raw === 'true' ? true : raw === 'false' ? false : undefined;
}

function pickNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined;
}

function pickBoolean(value: unknown): boolean | undefined {
  return typeof value === 'boolean' ? value : undefined;
}

function pickStripMode(value: unknown): HookConfig['stripMode'] | undefined {
  return value === 'code_and_math' || value === 'balanced' || value === 'strict' ? value : undefined;
}

function pickSupervisorMode(value: unknown): SupervisorMode | undefined {
  return value === 'full' || value === 'repair-only' ? value : undefined;
}

/** Model slugs are `provider/model` strings; blank strings are treated as unset. */
function pickModelSlug(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed === '' ? undefined : trimmed;
}

function argRepairOverrides(value: unknown): Partial<ArgRepairConfig> {
  return typeof value === 'object' && value !== null ? (value as Partial<ArgRepairConfig>) : {};
}

/** A nested override object (`externalAccess`, `textToolCall`), or `{}`. */
function objectOverrides(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};
}

function pickReadPolicy(value: unknown): ReadPolicy | undefined {
  return READ_POLICIES.includes(value as ReadPolicy) ? (value as ReadPolicy) : undefined;
}

/**
 * File/options config tiers for `resolveHookConfig` (FR-056). Each tier
 * is a validated `SupervisorFileConfig` subset; `derivedModel` carries
 * the OpenCode-config-derived model (FR-058) and applies to
 * `auditorModel` only.
 */
export interface SupervisorConfigSources {
  /** Project-level config file (highest file tier). */
  project?: SupervisorFileConfig;
  /** Global user-level config file (lowest file tier). */
  global?: SupervisorFileConfig;
  /** Tuple-registration plugin options config. */
  options?: SupervisorFileConfig;
  /** Model derived from the OpenCode client config (auditorModel only). */
  derivedModel?: string;
}

/** First defined value, or undefined — `??` chains for heterogeneous tiers. */
const tiered = <T>(...values: (T | undefined)[]): T | undefined =>
  values.find((value) => value !== undefined);

/**
 * Resolves the effective hook-layer configuration with precedence
 * session plugin config → environment → project file → plugin options
 * → global file → derived model (auditorModel only) → `pluginConfig`
 * defaults (FR-056). `resolveAuditorConfig` owns the session/env/model
 * base tiers; the file and options tiers are validated subsets supplied
 * by the caller. `??` rather than `||` throughout: `false` and `0` are
 * meaningful settings and must not fall through to the defaults.
 *
 * Runtime reachability note (review finding #6, verified against
 * `@opencode-ai/plugin` 1.19.4): every hook receives only a
 * `sessionID` — no hook payload carries a session object with plugin
 * config (the `chat.params` input exposes sessionID, agent, model,
 * provider, and message, but no plugin config), so the session tier is
 * unreachable from the hook paths and exists for direct callers and
 * unit tests. The documented runtime chain is environment → files →
 * options → derived → defaults.
 *
 * @param session Optional session object carrying plugin config overrides.
 * @param sources File/options config tiers (validated by `src/config-file.ts`).
 * @returns The resolved hook-layer configuration.
 */
export function resolveHookConfig(
  session?: SessionWithPluginConfig,
  sources: SupervisorConfigSources = {}
): HookConfig {
  const overrides = sessionOverrides(session);
  // FR-075 (design D6): under the global lock, no tier above the
  // global file may turn a guard off — session overrides and the
  // environment included, since per-directory env tools (mise.toml
  // `[env]`, .envrc) let a repository set environment variables.
  const baseline = lockBaseline(sources.global, pluginConfig);
  const locked = baseline !== null;
  const guardOn = (value: boolean | undefined): boolean | undefined => (locked && value === false ? undefined : value);
  const fullMode = (value: SupervisorMode | undefined): SupervisorMode | undefined =>
    locked && value === 'repair-only' ? undefined : value;
  // FR-088 (external-access design D10): the external-access gate is
  // a guard — under the lock, tiers above the global file can neither
  // disable it nor relax `readPolicy` to 'allow'.
  const strictPolicy = (value: ReadPolicy | undefined): ReadPolicy | undefined =>
    locked && value === 'allow' ? undefined : value;
  // FR-120: a raised fail-open cap or `strict` stripping weakens the
  // trace check as surely as turning it off.
  const lockedCap = (key: (typeof LOCKED_CAP_KEYS)[number], value: number | undefined): number | undefined =>
    lockRejectsCap(baseline, key, value) ? undefined : value;
  const lockedStripMode = (value: HookConfig['stripMode'] | undefined): HookConfig['stripMode'] | undefined =>
    lockRejectsStripMode(baseline, value) ? undefined : value;
  // FR-121: a global file that locks and names an auditor pins it.
  const auditorPinned = baseline?.auditorModel !== undefined;
  const memoOverrides = memoLimitOverrides(overrides.memoLimits);
  const repairOverrides = argRepairOverrides(overrides.argRepair);
  const accessOverrides = objectOverrides(overrides.externalAccess);
  const textCallOverrides = objectOverrides(overrides.textToolCall);
  const base = resolveAuditorConfig(pluginConfig, session);
  const auditorModel = auditorPinned
    ? sources.global?.auditorModel
    : tiered(
        base.auditorModel,
        sources.project?.auditorModel,
        sources.options?.auditorModel,
        sources.global?.auditorModel,
        sources.derivedModel
      );
  return {
    ...base,
    auditorModel,
    auditorVariant: auditorPinned
      ? sources.global?.auditorVariant
      : tiered(
          base.auditorVariant,
          sources.project?.auditorVariant,
          sources.options?.auditorVariant,
          sources.global?.auditorVariant
        ),
    maxRegenerations:
      pickNumber(overrides.maxRegenerations) ??
      envNumber(ENV_MAX_REGENERATIONS) ??
      tiered(sources.project?.maxRegenerations, sources.options?.maxRegenerations, sources.global?.maxRegenerations) ??
      base.maxRegenerations,
    stripMode:
      lockedStripMode(pickStripMode(overrides.stripMode)) ??
      lockedStripMode(pickStripMode(envText(ENV_STRIP_MODE))) ??
      tiered(sources.project?.stripMode, sources.options?.stripMode, sources.global?.stripMode) ??
      base.stripMode,
    blockRewardHacking:
      guardOn(pickBoolean(overrides.blockRewardHacking)) ??
      guardOn(envBoolean(ENV_BLOCK_REWARD_HACKING)) ??
      tiered(sources.project?.blockRewardHacking, sources.options?.blockRewardHacking, sources.global?.blockRewardHacking) ??
      base.blockRewardHacking,
    requireStepReferenceInTools:
      guardOn(pickBoolean(overrides.requireStepReferenceInTools)) ??
      guardOn(envBoolean(ENV_REQUIRE_STEP_REFERENCE)) ??
      tiered(
        sources.project?.requireStepReferenceInTools,
        sources.options?.requireStepReferenceInTools,
        sources.global?.requireStepReferenceInTools
      ) ??
      base.requireStepReferenceInTools,
    memoLimits: {
      maxSolvedItems:
        pickNumber(memoOverrides.maxSolvedItems) ??
        envNumber(ENV_MEMO_MAX_SOLVED_ITEMS) ??
        tiered(sources.project?.memoLimits?.maxSolvedItems, sources.options?.memoLimits?.maxSolvedItems, sources.global?.memoLimits?.maxSolvedItems) ??
        pluginConfig.memoLimits.maxSolvedItems,
      maxCritiques:
        pickNumber(memoOverrides.maxCritiques) ??
        envNumber(ENV_MEMO_MAX_CRITIQUES) ??
        tiered(sources.project?.memoLimits?.maxCritiques, sources.options?.memoLimits?.maxCritiques, sources.global?.memoLimits?.maxCritiques) ??
        pluginConfig.memoLimits.maxCritiques,
      maxReminders:
        pickNumber(memoOverrides.maxReminders) ??
        envNumber(ENV_MEMO_MAX_REMINDERS) ??
        tiered(sources.project?.memoLimits?.maxReminders, sources.options?.memoLimits?.maxReminders, sources.global?.memoLimits?.maxReminders) ??
        pluginConfig.memoLimits.maxReminders,
      maxReports:
        pickNumber(memoOverrides.maxReports) ??
        envNumber(ENV_MEMO_MAX_REPORTS) ??
        tiered(sources.project?.memoLimits?.maxReports, sources.options?.memoLimits?.maxReports, sources.global?.memoLimits?.maxReports) ??
        pluginConfig.memoLimits.maxReports,
    },
    maxOnDemandAudits:
      pickNumber(overrides.maxOnDemandAudits) ??
      envNumber(ENV_MAX_ON_DEMAND_AUDITS) ??
      tiered(sources.project?.maxOnDemandAudits, sources.options?.maxOnDemandAudits, sources.global?.maxOnDemandAudits) ??
      pluginConfig.maxOnDemandAudits,
    maxTimeoutFailOpens:
      lockedCap('maxTimeoutFailOpens', pickNumber(overrides.maxTimeoutFailOpens)) ??
      lockedCap('maxTimeoutFailOpens', envNumber(ENV_MAX_TIMEOUT_FAIL_OPENS)) ??
      tiered(sources.project?.maxTimeoutFailOpens, sources.options?.maxTimeoutFailOpens, sources.global?.maxTimeoutFailOpens) ??
      pluginConfig.maxTimeoutFailOpens,
    maxCoveredTimeoutFailOpens:
      lockedCap('maxCoveredTimeoutFailOpens', pickNumber(overrides.maxCoveredTimeoutFailOpens)) ??
      lockedCap('maxCoveredTimeoutFailOpens', envNumber(ENV_MAX_COVERED_TIMEOUT_FAIL_OPENS)) ??
      tiered(sources.project?.maxCoveredTimeoutFailOpens, sources.options?.maxCoveredTimeoutFailOpens, sources.global?.maxCoveredTimeoutFailOpens) ??
      pluginConfig.maxCoveredTimeoutFailOpens,
    mode:
      fullMode(pickSupervisorMode(overrides.mode)) ??
      fullMode(pickSupervisorMode(envText(ENV_MODE))) ??
      tiered(sources.project?.mode, sources.options?.mode, sources.global?.mode) ??
      pluginConfig.mode,
    argRepair: {
      enabled:
        pickBoolean(repairOverrides.enabled) ??
        tiered(sources.project?.argRepair?.enabled, sources.options?.argRepair?.enabled, sources.global?.argRepair?.enabled) ??
        pluginConfig.argRepair.enabled,
      model:
        pickModelSlug(repairOverrides.model) ??
        envText(ENV_REPAIR_MODEL) ??
        tiered(sources.project?.argRepair?.model, sources.options?.argRepair?.model, sources.global?.argRepair?.model) ??
        auditorModel,
      tools:
        tiered(sources.project?.argRepair?.tools, sources.options?.argRepair?.tools, sources.global?.argRepair?.tools) ??
        pluginConfig.argRepair.tools,
      maxPerSession:
        pickNumber(repairOverrides.maxPerSession) ??
        tiered(sources.project?.argRepair?.maxPerSession, sources.options?.argRepair?.maxPerSession, sources.global?.argRepair?.maxPerSession) ??
        pluginConfig.argRepair.maxPerSession,
      timeoutMs:
        pickNumber(repairOverrides.timeoutMs) ??
        tiered(sources.project?.argRepair?.timeoutMs, sources.options?.argRepair?.timeoutMs, sources.global?.argRepair?.timeoutMs) ??
        pluginConfig.argRepair.timeoutMs,
    },
    externalAccess: {
      enabled:
        guardOn(pickBoolean(accessOverrides.enabled)) ??
        guardOn(envBoolean(ENV_EXTERNAL_ACCESS)) ??
        tiered(
          sources.project?.externalAccess?.enabled,
          sources.options?.externalAccess?.enabled,
          sources.global?.externalAccess?.enabled
        ) ??
        pluginConfig.externalAccess.enabled,
      readPolicy:
        strictPolicy(pickReadPolicy(accessOverrides.readPolicy)) ??
        strictPolicy(pickReadPolicy(envText(ENV_EXTERNAL_ACCESS_READ_POLICY))) ??
        tiered(
          sources.project?.externalAccess?.readPolicy,
          sources.options?.externalAccess?.readPolicy,
          sources.global?.externalAccess?.readPolicy
        ) ??
        pluginConfig.externalAccess.readPolicy,
    },
    // FR-094: not a guard, so the lock leaves it alone.
    textToolCall: {
      enabled:
        pickBoolean(textCallOverrides.enabled) ??
        envBoolean(ENV_TEXT_TOOL_CALL) ??
        tiered(sources.project?.textToolCall?.enabled, sources.options?.textToolCall?.enabled, sources.global?.textToolCall?.enabled) ??
        pluginConfig.textToolCall.enabled,
      maxPerSession:
        pickNumber(textCallOverrides.maxPerSession) ??
        envNumber(ENV_TEXT_TOOL_CALL_MAX) ??
        tiered(
          sources.project?.textToolCall?.maxPerSession,
          sources.options?.textToolCall?.maxPerSession,
          sources.global?.textToolCall?.maxPerSession
        ) ??
        pluginConfig.textToolCall.maxPerSession,
    },
  };
}

// ── Session state (design D4) ──────────────────────────────────────

/** One session's supervision state (design D4): plugin-owned, in-process only. */
export interface SessionState {
  /** Session goal — the first user message (FR-013; captured by `chat.message`). */
  goal: string | undefined;
  /**
   * Human-typed user messages after the goal, oldest first, the most
   * recent `AUDIT_USER_MESSAGES_CAP` kept (FR-116): they amend the
   * goal, so every audit lists them.
   */
  laterUserMessages: string[];
  /**
   * Verified trace (FR-006, FR-063): recorded step text plus its audit
   * outcome. Passed steps join (recorded in 3.2); a step that failed a
   * minor deterministic invariant stays too, marked `passed: false` —
   * the trace is a path ledger (FR-010), and a misstated tally does not
   * revoke the part's file reasoning.
   */
  verifiedSteps: VerifiedTraceEntry[];
  /** Steer critiques delivered this session, bounded by maxRegenerations (FR-007). */
  critiqueCount: number;
  /** Bounded solved-items log (FR-014; appended by `tool.execute.after`). */
  solvedItems: SolvedItem[];
  /** Delivered and withheld critiques (FR-015). */
  critiqueLog: CritiqueRecord[];
  /** Agent-set reminders (FR-020), stored bounded to the most recent (FR-023). */
  reminders: Reminder[];
  /** Monotonic reminder-id sequence (design D3): ids are `r<n>` and never recycled. */
  reminderSeq: number;
  /** Agent self-reported events (FR-034), bounded to the most recent (FR-035). */
  agentReports: AgentReport[];
  /** On-demand audits run this session (FR-039); bound is `maxOnDemandAudits`. */
  onDemandAuditCount: number;
  /** Directive ids whose `when` rules matched a tool call (FR-029), deduped for the session. */
  triggeredDirectives: string[];
  /** Gate keys approved this session (FR-046), deduped so each grant logs once. */
  grantedGates: Set<string>;
  /** Profile+tool pairs whose trace-check exemption has logged (FR-074), deduped per session. */
  traceExemptionNotices: Set<string>;
  /**
   * Reasoning-part identities already observed, keyed
   * `sessionID:messageID:partID` (spike 1.1), so duplicate audits are
   * structurally impossible (FR-001).
   */
  seenParts: Set<string>;
  /**
   * In-flight audit continuations (FR-067, design D8): promises the
   * event hook registers after dedupe, resolving only after the trace
   * mutation (or the eviction/critique decision), so a waiting tool
   * call always re-reads a settled trace. Deregistered in a finally.
   * Each entry carries the stripped step's path tokens (FR-070,
   * design D3), so the guard can see whether a blocked token is
   * provably named by reasoning still under audit.
   */
  pendingAudits: Map<Promise<unknown>, string[]>;
  /**
   * Trace-check waits that timed out and failed open this session
   * (FR-067, design D8); the cap is `maxTimeoutFailOpens`. Past the
   * cap a timed-out wait blocks naming the still-unsettled audit.
   */
  timeoutFailOpens: number;
  /**
   * Covered trace-check waits that timed out and failed open this
   * session (FR-070, design D4) — the blocked token was named by an
   * in-flight audit's step text; the cap is
   * `maxCoveredTimeoutFailOpens`. Past the cap a timed-out covered
   * wait blocks naming the still-unsettled audit.
   */
  coveredTimeoutFailOpens: number;
  /**
   * Provider/model identity captured from `chat.message` hook payloads
   * (tool-arg repair): drives the per-model tool-schema lookup so repair
   * validates against the schema the live model actually sees.
   */
  modelIdentity: { providerID: string; modelID: string } | undefined;
  /** Repair-model invocations used this session; bounded by `argRepair.maxPerSession`. */
  repairAttempts: number;
  /** Log-once keys for repair notices, so repeated skips do not spam the plugin log. */
  repairNotices: Set<string>;
  /**
   * The session's agent (FR-072): the `agent` of the latest user
   * message seen by `chat.message`. Matched by global profiles.
   */
  agent: string | undefined;
  /**
   * The session's task command (FR-072): the latest slash command seen
   * by `command.execute.before`, without a leading `/`, kept for that
   * command's task (see `commandEnded`). Matched by global profiles.
   */
  command: string | undefined;
  /**
   * True once the session went idle after `command` was recorded
   * (FR-072): the command's task has ended, so the next human-typed
   * (non-synthetic) user message clears `command` unless it is
   * itself a slash command.
   */
  commandEnded: boolean;
  /**
   * The parent session (FR-072, design D4): a session ID, `null` for a
   * root session, `undefined` while unknown. A failed lookup is not
   * cached: it is retried after `parentLookupRetryAt`.
   */
  parentID: string | null | undefined;
  /** Epoch ms before which a failed parent lookup is not retried (design D4). */
  parentLookupRetryAt: number;
  /**
   * Question-flow external-access grants (FR-085, external-access
   * design D6): `once` and `session` lifetimes, bounded to the most
   * recent MAX_SESSION_GRANTS. Session grants also apply to
   * descendant sessions; once grants are removed when spent (FR-086).
   */
  externalGrants: ExternalGrant[];
  /** Pending `request_access` requests (FR-084), bounded to MAX_PENDING_ACCESS_REQUESTS. */
  pendingAccessRequests: AccessRequest[];
  /** Monotonic request-id sequence: ids are `ax<n>` and never recycled. */
  accessRequestSeq: number;
  /**
   * Text tool-call corrections in a row (FR-092, design D4): a clean
   * idle check or a human-typed message resets it; the bound is
   * `textToolCall.maxPerSession`.
   */
  textToolCallStreak: number;
  /** The last assistant message the idle check assessed (FR-093): the two idle notifications of a turn check it once. */
  textToolCallChecked: string | undefined;
  /** True while an idle check runs (FR-093), set before any await so concurrent idles cannot both steer. */
  textToolCallInFlight: boolean;
}

/** Module-level state (design D4), keyed by session ID. */
const sessions = new Map<string, SessionState>();

function emptySessionState(): SessionState {
  return {
    goal: undefined,
    laterUserMessages: [],
    verifiedSteps: [],
    critiqueCount: 0,
    solvedItems: [],
    critiqueLog: [],
    reminders: [],
    reminderSeq: 0,
    agentReports: [],
    onDemandAuditCount: 0,
    triggeredDirectives: [],
    grantedGates: new Set(),
    traceExemptionNotices: new Set(),
    seenParts: new Set(),
    pendingAudits: new Map(),
    timeoutFailOpens: 0,
    coveredTimeoutFailOpens: 0,
    modelIdentity: undefined,
    repairAttempts: 0,
    repairNotices: new Set(),
    agent: undefined,
    command: undefined,
    commandEnded: false,
    parentID: undefined,
    parentLookupRetryAt: 0,
    externalGrants: [],
    pendingAccessRequests: [],
    accessRequestSeq: 0,
    textToolCallStreak: 0,
    textToolCallChecked: undefined,
    textToolCallInFlight: false,
  };
}

/**
 * Wiring degradations recorded during the v2 adapter's `setup` (FR-124):
 * one report record per degraded feature — an eviction-protected system
 * record (see `AgentReport.system`) for each inactive security guard, an
 * ordinary record for each disabled convenience feature. Every session
 * this plugin load supervises starts with copies of these records in its
 * agent-console report storage (see `sessionState.get`), so the
 * degradation reaches the engineer through the memo and the console, not
 * the log alone. Empty on v1 hosts (nothing records into it) and on a
 * clean v2 load; reset at each verified-v2 `setup` entry (FR-134: a
 * v1 `setup()` no-ops before this line) and cleared at unload (the
 * returned cleanup) so the registry never outlives its load — a reload
 * that registers everything never reseeds stale notices, and a session
 * born after the load never sees notices it cannot belong to.
 * Structurally bounded: each
 * adapter wiring records at most once per load (one record per guard it
 * carries plus one for its convenience features), and the wiring count
 * is fixed.
 */
const v2DegradationRecords: AgentReport[] = [];

/**
 * Host runtime marker (FR-124, review round 2): `server()` marks v1,
 * `setup()` marks v2 — one module instance serves one host process.
 * `setup()` marks v2 only on a host verified as v2 (FR-134): its v1
 * no-op path touches nothing. The marker MUST be assigned AFTER
 * `setup()`'s delegated `startV2Server` call: that call runs
 * `server()`, whose first statement resets the marker to 'v1'
 * (fix-loop iteration 3 caught the clobber; the v2-wording test
 * drives the real entry order). Shared log wording reads the marker
 * so v2 stops promising a v1-style host-model retry that can never
 * succeed there (`config.get` always rejects on v2).
 */
let hostRuntime: 'v1' | 'v2' = 'v1';

/**
 * The identity line's auditor label when no auditor model resolved
 * (FR-055): a failed host lookup reads as pending on v1 and as
 * unavailable on v2, where the lookup can never succeed.
 *
 * @param lookupFailed Whether the derived host-model lookup failed.
 * @returns The label that stands in for the auditor model.
 */
const missingAuditorLabel = (lookupFailed: boolean): string => {
  if (!lookupFailed) {
    return 'none — LLM audit disabled';
  }
  return hostRuntime === 'v2' ? 'unavailable on v2 — set auditorModel' : 'pending host lookup';
};

/**
 * The warning logged when no auditor model resolved: a failed host
 * lookup promises a retry on v1, names the missing config domain on
 * v2, and an authoritative absence says no model is configured.
 *
 * @param lookupFailed Whether the derived host-model lookup failed.
 * @returns The warning text.
 */
const missingAuditorWarning = (lookupFailed: boolean): string => {
  if (!lookupFailed) {
    return 'LLM peer audit disabled: no auditor model configured (deterministic invariants remain active)';
  }
  // Review round 2 (MEDIUM): on v2 the failure is permanent — the
  // plugin context has no config domain — so the wording must not
  // promise the v1 retry that can never succeed.
  return hostRuntime === 'v2'
    ? 'LLM peer audit disabled: the OpenCode v2 plugin context has no config domain, so the host model lookup cannot succeed — set auditorModel to enable it (deterministic invariants remain active)'
    : 'LLM peer audit disabled: host model lookup failed — will retry on the next event (deterministic invariants remain active)';
};

/**
 * Session-state accessor (design D4). `get` initializes the session's
 * entry on first access (get/init) and returns the live object — array
 * and Set mutations write through. Fresh state is seeded with the
 * current v2 load's degradation records (FR-124): setup runs before any
 * session initializes, so a session born under a degraded load carries
 * the notices from its first report read, in protected system slots the
 * report cap cannot evict. `peek` reads without initializing,
 * for read-only consumers (the memo transform) that must not create
 * state as a lookup side effect. `cleanup` drops one session's state;
 * `clearAll` backs `dispose`. No persistence: state dies with the
 * opencode process, matching v0 behavior.
 */
export const sessionState = {
  /**
   * Gets (initializing on first access) the live supervision state.
   * @param sessionId The supervised session's ID.
   * @returns The session's state; mutations write through to the Map.
   */
  get(sessionId: string): SessionState {
    const existing = sessions.get(sessionId);
    if (existing !== undefined) {
      return existing;
    }
    const created = emptySessionState();
    if (v2DegradationRecords.length > 0) {
      // Copies, not aliases: each session's report storage is its own
      // bounded array (FR-035); the registry feeds fresh sessions only.
      created.agentReports = v2DegradationRecords.map((record) => ({ ...record }));
    }
    sessions.set(sessionId, created);
    return created;
  },
  /**
   * Peeks at the session's supervision state without initializing it.
   * @param sessionId The supervised session's ID.
   * @returns The session's live state, or undefined when none exists.
   */
  peek(sessionId: string): SessionState | undefined {
    return sessions.get(sessionId);
  },
  /**
   * Drops one session's supervision state.
   * @param sessionId The supervised session's ID.
   */
  cleanup(sessionId: string): void {
    sessions.delete(sessionId);
  },
  /** Drops every session's state (dispose). */
  clearAll(): void {
    sessions.clear();
  },
};

/** Title prefixes that mark a session as supervisor side-session machinery (FR-099). */
export const SIDE_SESSION_TITLE_PREFIXES: readonly string[] = ['supervisor-audit @', 'supervisor-repair @'];

/**
 * Upper bound on one auditor prompt (FR-101). A stuck auditor model
 * used to hold its side session (and every tool call waiting on the
 * audit's trace coverage) open forever; past this bound the side
 * session is aborted and deleted and the audit fails open (FR-005).
 */
export const AUDIT_TIMEOUT_MS = 180_000;

/** Process-wide cap on in-flight auditor side sessions (FR-102). */
export const MAX_CONCURRENT_AUDITS = 4;

/**
 * Prompt-body tool map that disables every tool in a side session
 * (FR-100). OpenCode turns each entry into a session permission rule
 * with pattern `*`, and a `*`/deny rule hides the tools it matches —
 * the audit and repair prompts are self-contained, so the side
 * session needs none, and a tool-using auditor only multiplies the
 * reasoning parts a duplicate plugin copy would audit.
 */
const SIDE_SESSION_TOOLS: Record<string, boolean> = { '*': false };

/** Process-wide supervisor state shared by every copy of the plugin (FR-099, FR-102, FR-103). */
export interface SharedSupervisorState {
  /** Live side-session IDs (see `auditorSessionIds`). */
  sideSessionIds: Set<string>;
  /** Auditor side sessions currently in flight (FR-102). */
  auditsInFlight: number;
  /** Module URLs of the plugin copies started per directory (FR-103). */
  loadsByDirectory: Map<string, Set<string>>;
}

const SHARED_STATE_KEY = Symbol.for('opencode-agent-supervisor.shared-state');

/**
 * The process-wide supervisor state, created on first use. It lives
 * on `globalThis` under a registry symbol so separate module copies
 * of the plugin (npm and path entries, or two versions) share one
 * instance. Missing fields are filled in, so a copy of a later
 * version that adds fields can still use a record an earlier copy
 * created.
 *
 * @returns The shared state record.
 */
export function sharedSupervisorState(): SharedSupervisorState {
  const store = globalThis as unknown as Record<symbol, Partial<SharedSupervisorState> | undefined>;
  const state = store[SHARED_STATE_KEY] ?? {};
  state.sideSessionIds ??= new Set<string>();
  state.auditsInFlight ??= 0;
  state.loadsByDirectory ??= new Map<string, Set<string>>();
  store[SHARED_STATE_KEY] = state;
  return state as SharedSupervisorState;
}

/**
 * Whether a session title marks a supervisor side session (FR-099).
 *
 * @param title The session title from a session event.
 * @returns True when the title starts with a side-session marker.
 */
export function isSideSessionTitle(title: unknown): boolean {
  return typeof title === 'string' && SIDE_SESSION_TITLE_PREFIXES.some((prefix) => title.startsWith(prefix));
}

/**
 * Records that the plugin copy at `moduleUrl` started for
 * `directory` (FR-103).
 *
 * @param directory The plugin input's project directory.
 * @param moduleUrl The starting copy's `import.meta.url`.
 * @returns The module URLs of OTHER copies already started for the
 *   directory; empty for a first load or a reload of the same copy.
 */
export function registerPluginLoad(directory: string, moduleUrl: string): string[] {
  const loads = sharedSupervisorState().loadsByDirectory;
  const urls = loads.get(directory) ?? new Set<string>();
  const others = [...urls].filter((url) => url !== moduleUrl);
  urls.add(moduleUrl);
  loads.set(directory, urls);
  return others;
}

/**
 * Live auditor side-session IDs — self-suppression for the plugin's
 * own machinery (review iteration 2, HIGH finding). The plugin host
 * dispatches every bus event in the plugin's directory to these
 * hooks, and `createInvokeModel` creates its side sessions with the
 * SAME `query: { directory }` — so without suppression the auditor
 * model's own reasoning parts re-enter the `event` hook (recursively
 * spawning further side sessions with a reasoning-emitting auditor),
 * `chat.message` can capture the audit prompt as a side-session
 * goal, and the memo transform can inject the supervision memo
 * into the audit calls. Every hook short-circuits when the incoming
 * session ID is in this set: the pipeline supervises the target
 * conversation, not the plugin's own machinery (FR-001/D2 intent).
 * `createInvokeModel` adds an ID the moment `create` resolves —
 * before prompting — and discards it when the side session is
 * cleaned up, so the set tracks exactly the live side sessions.
 *
 * FR-099: the set is process-wide (see `sharedSupervisorState`), not
 * module-scoped. Two copies of the plugin loaded for one directory
 * (an npm entry in the global config plus a path entry in the
 * project config) used to hold separate sets, so each audited the
 * other's side sessions — audits of audits, thousands of stuck side
 * sessions. The `event` hook also registers any session whose title
 * carries a side-session marker, which covers copies of older
 * versions that never join the shared set.
 */
const auditorSessionIds = sharedSupervisorState().sideSessionIds;

/**
 * Monotonic sequence for memo message ids (FR-016): the messages-
 * transform handler appends a fresh memo message per turn; the ids
 * only need to be unique within a dispatch payload, never persisted.
 */
let memoMessageSeq = 0;

/**
 * Whether `sessionId` names one of the plugin's own live auditor
 * side sessions (see `auditorSessionIds`) — the self-suppression
 * check every hook runs before any other logic.
 *
 * @param sessionId The incoming hook's session ID, when present.
 * @returns True when the session is the plugin's own machinery.
 */
function isAuditorSessionId(sessionId: string | undefined): boolean {
  return sessionId !== undefined && auditorSessionIds.has(sessionId);
}

// ── Memo inputs (task 3.4): goal text, solved outcomes, bounds ────

/** Maximum length of a stored solved-item outcome (FR-014 "short outcome"), ellipsis included. */
const SOLVED_OUTCOME_MAX_LENGTH = 80;

/**
 * Prefix of the raw tool output `solvedOutcome` inspects (review
 * iteration 2, LOW): slicing BEFORE collapsing keeps the per-call
 * work constant regardless of output size — tool outputs can be
 * enormous, and regex-collapsing them whole made the cost
 * proportional to that size. The prefix is 2.5x the rendered
 * bound, so outcomes for outputs under it are byte-identical to
 * the unbounded form; beyond it, content past the prefix cannot
 * influence an 80-character summary.
 */
const SOLVED_OUTCOME_PREFIX_LENGTH = 200;

/**
 * Extracts a chat message's user-authored text (FR-013): the joined,
 * trimmed text of its non-synthetic text parts. Synthetic parts — this
 * plugin's own critiques, host auto-continues, other plugins'
 * injections — are not user input and must never become the goal;
 * non-text parts carry no user prose. Structurally defensive (FR-005):
 * an odd payload yields empty text — no goal — rather than a throw.
 *
 * @param parts The message's parts, when present.
 * @returns The joined, trimmed user text; empty when there is none.
 */
function userMessageText(parts: unknown): string {
  if (!Array.isArray(parts)) {
    return '';
  }
  const texts: string[] = [];
  for (const part of parts) {
    if (typeof part === 'object' && part !== null && part.type === 'text' && part.synthetic !== true) {
      if (typeof part.text === 'string') {
        texts.push(part.text);
      }
    }
  }
  return texts.join('\n\n').trim();
}

/**
 * Derives a solved item's short outcome (FR-014): the tool output
 * collapsed to a single line (whitespace runs become one space — each
 * memo entry must stay one line) and truncated to
 * SOLVED_OUTCOME_MAX_LENGTH characters, ellipsis included. The
 * collapse input is sliced to a bounded prefix first (review
 * iteration 2, LOW) so the per-call work is constant rather than
 * proportional to tool-output size. The
 * `tool.execute.after` typings expose no error field (only
 * title/output/metadata), so an absent or unreadable output logs the
 * brief placeholder 'completed' — the call did complete, which is all
 * the memo line claims.
 *
 * @param output The hook's output payload, when present.
 * @returns The bounded single-line outcome summary.
 */
function solvedOutcome(output: unknown): string {
  const raw =
    typeof output === 'object' && output !== null && typeof (output as { output?: unknown }).output === 'string'
      ? (output as { output: string }).output
      : '';
  // Slice to the bounded prefix BEFORE collapsing (review iteration
  // 2, LOW): constant per-call work; under-prefix outputs unchanged.
  const collapsed = raw.slice(0, SOLVED_OUTCOME_PREFIX_LENGTH).replace(/\s+/g, ' ').trim();
  if (collapsed === '') {
    return 'completed';
  }
  if (collapsed.length <= SOLVED_OUTCOME_MAX_LENGTH) {
    return collapsed;
  }
  return `${collapsed.slice(0, SOLVED_OUTCOME_MAX_LENGTH - 3)}...`;
}

/**
 * One solved-items entry for a completed call: the memo's one-line
 * outcome (FR-014) plus, when the output says more than that line, the longer
 * head-and-tail excerpt the audit prompt shows for recent calls
 * (FR-114, issue #91).
 */
function solvedEntry(tool: string, output: unknown): SolvedItem {
  const raw =
    typeof output === 'object' && output !== null && typeof (output as { output?: unknown }).output === 'string'
      ? (output as { output: string }).output
      : '';
  const outcome = solvedOutcome(output);
  const detail = excerptToolOutput(raw);
  // Store the excerpt only when it says more than the outcome line.
  return detail === '' || detail === outcome ? { tool, outcome } : { tool, outcome, detail };
}

/**
 * The calls appended to the solved-items log after `lastBefore` (FR-114):
 * the log is trimmed in place at its retention bound, so a length
 * comparison cannot tell what is new. Entries are unique objects, so
 * the snapshot's last entry marks the boundary. With no snapshot entry,
 * or one already trimmed away, every entry counts as later.
 */
function solvedItemsAfter(items: readonly SolvedItem[], lastBefore: SolvedItem | undefined): SolvedItem[] {
  const at = lastBefore === undefined ? -1 : items.lastIndexOf(lastBefore);
  return items.slice(at + 1);
}

/**
 * The session's completed tool calls as the audit prompt's progress
 * section (FR-115, issue #87): the solved-items log at audit time, so
 * a goal rule such as "do not edit before X succeeds" is judged
 * against calls that already happened. A log at its retention bound
 * may have dropped older calls, and the section says so.
 */
function auditProgress(solvedItems: readonly SolvedItem[]): string {
  return renderSessionProgress(solvedItems, undefined, solvedItems.length >= SOLVED_RETENTION_CAP);
}

/**
 * Appends to a most-recent-bounded log — the storage side of FR-017.
 * Pushes the entry, then trims the array in place to its `cap` most
 * recent entries (the tail — the same end `buildMemo` renders from).
 *
 * Storage is trimmed to exactly the render cap with NO headroom
 * factor, a deliberate choice: `buildMemo` can never render more than
 * the cap, both bounds read the same memoLimits resolution chain
 * (session config → environment → defaults), and a lowered cap only
 * discards entries that could never render — so anything beyond the
 * cap is pure memory waste in a long session. Trimming mutates the
 * existing array (`splice`/`length`), never replacing it, so live
 * state references stay valid. A cap of zero or less keeps nothing.
 *
 * @param log The session-state log array to append to.
 * @param entry The entry to append.
 * @param cap The maximum number of entries to store.
 */
function appendBounded<T>(log: T[], entry: T, cap: number): void {
  log.push(entry);
  if (cap <= 0) {
    log.length = 0;
    return;
  }
  if (log.length > cap) {
    log.splice(0, log.length - cap);
  }
}

// ── D2: auditor side-session adapter ───────────────────────────────

// The plugin package does not re-export the SDK types, so derive them
// from the client (the .opencode/lib/agent-executor.ts convention).
type SessionPromptOptions = Parameters<PluginInput['client']['session']['prompt']>[0];
type SessionPromptResponse = Awaited<ReturnType<PluginInput['client']['session']['prompt']>>;
type SessionPromptPart = NonNullable<SessionPromptResponse['data']>['parts'][number];

/** Tool-list response shapes (tool-arg repair): `parameters` carries each tool's JSON schema. */
type ToolListResponse = Awaited<ReturnType<PluginInput['client']['tool']['list']>>;
type ToolListEntry = NonNullable<ToolListResponse['data']>[number];

/** Session-message list response shape (tool-arg repair evidence + identity fallback). */
type SessionMessagesResponse = Awaited<ReturnType<PluginInput['client']['session']['messages']>>;
type SessionMessage = NonNullable<SessionMessagesResponse['data']>[number];

/** Prompt body augmented with `variant`, which the SDK typings lag (agent-executor convention). */
type PromptBodyWithVariant = NonNullable<SessionPromptOptions['body']> & { variant?: string };

function errorText(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  if (typeof error === 'string') {
    return error;
  }
  try {
    return JSON.stringify(error) ?? 'unknown error';
  } catch {
    return 'unknown error';
  }
}

/**
 * Formats a failed client response for a rejection message: the error
 * payload when present, otherwise the HTTP status. Mirrors
 * agent-executor's `responseFailure`, trimmed to the adapter's needs.
 *
 * @param label What operation failed.
 * @param response The client response that carried no usable data.
 * @returns A human-readable failure description.
 */
function responseFailure(label: string, response: { error?: unknown; response?: { status?: number } }): string {
  if (response.error !== undefined && response.error !== null) {
    return `${label}: ${errorText(response.error)}`;
  }
  const status = response.response?.status;
  return status !== undefined ? `${label}: HTTP ${status}` : `${label}: missing response data`;
}

/**
 * Splits a "<provider>/<model-id>" slug the way agent-executor's
 * `directModelIdentity` does.
 *
 * @param model The configured auditor model slug.
 * @returns The provider/model pair, or null when the slug is malformed.
 */
function splitModelSlug(model: string): { providerID: string; modelID: string } | null {
  const separator = model.indexOf('/');
  if (separator <= 0 || separator === model.length - 1) {
    return null;
  }
  return { providerID: model.slice(0, separator), modelID: model.slice(separator + 1) };
}

/**
 * Lenient response-text extraction (design D2): joins the response's
 * non-ignored text parts. Structurally defensive so a runtime shape
 * drift yields empty text (and a rejection upstream) rather than a crash.
 *
 * @param parts The prompted message's parts, when present.
 * @returns The joined, trimmed response text.
 */
function extractResponseText(parts: readonly SessionPromptPart[] | undefined): string {
  if (!Array.isArray(parts)) {
    return '';
  }
  return parts
    .filter((part): part is Extract<SessionPromptPart, { type: 'text' }> => part.type === 'text' && part.ignored !== true)
    .map((part) => part.text)
    .join('\n\n')
    .trim();
}

/**
 * Builds the D2 `invokeModel` adapter: each call creates a dedicated
 * auditor side session — never the supervised conversation (FR-004) —
 * and prompts it with the configured auditor model/variant, mirroring
 * `.opencode/lib/agent-executor.ts`'s session.create/session.prompt call
 * shapes. A fresh session per audit keeps the peer audit stateless per
 * call (FR-001) with no cross-audit context bleed. The side session's
 * ID is registered for hook self-suppression the moment `create`
 * resolves — before prompting — and discarded at cleanup (review
 * iteration 2, HIGH; see `auditorSessionIds`). The side session is
 * deleted on EVERY exit path (review finding #10, widened to the
 * failure paths by review iteration 2): it is ephemeral scaffolding,
 * and without deletion N persistent `supervisor-audit @ ...` sessions
 * accumulate per audit — including failed audits, which in the
 * designed degradation mode (unauthenticated auditor) is every
 * audit. Deletion runs fail-open in its own try/catch — a delete
 * failure logs, never fails the audit, and never masks the original
 * error on a failure path. Failures still reject so `runPeerAudit`'s
 * fail-open path (FR-005) records them.
 *
 * @param client The plugin input's OpenCode HTTP client.
 * @param directory The project directory scoping the side session.
 * @param logger The plugin logger (server log, FR-052).
 * @returns The InvokeModel function driving the auditor side session.
 */
export function createInvokeModel(
  client: PluginInput['client'],
  directory: string,
  logger?: PluginLogger,
  limits?: { timeoutMs?: number; maxConcurrent?: number }
): InvokeModel {
  // Review round 2 (additive signature): the logger is optional so
  // 2-arg callers from 2.4.0 keep working — without one, delete
  // failures fall back to the shared silent logger (review round 5)
  // rather than throwing.
  const log = logger ?? silentPluginLogger;
  const timeoutMs = limits?.timeoutMs ?? AUDIT_TIMEOUT_MS;
  const maxConcurrent = limits?.maxConcurrent ?? MAX_CONCURRENT_AUDITS;
  const shared = sharedSupervisorState();
  return async (prompt: string, config: AuditConfig): Promise<string> => {
    if (config.auditorModel === undefined) {
      throw new Error('no auditor model configured');
    }
    const identity = splitModelSlug(config.auditorModel);
    if (identity === null) {
      throw new Error(`auditor model '${config.auditorModel}' is not a <provider>/<model-id> slug`);
    }
    // FR-102: over the process-wide cap, reject BEFORE creating a side
    // session — runPeerAudit fails open (FR-005) and nothing leaks.
    if (shared.auditsInFlight >= maxConcurrent) {
      throw new Error(`auditor busy: ${shared.auditsInFlight} audits already in flight (cap ${maxConcurrent})`);
    }
    shared.auditsInFlight += 1;
    try {
      return await runAuditorSideSession(prompt, config, identity);
    } finally {
      shared.auditsInFlight -= 1;
    }
  };

  async function runAuditorSideSession(
    prompt: string,
    config: AuditConfig,
    identity: { providerID: string; modelID: string }
  ): Promise<string> {
    const created = await client.session.create({
      body: {
        title: `supervisor-audit @ ${config.auditorModel}${config.auditorVariant !== undefined ? ` (${config.auditorVariant})` : ''}`,
      },
      query: { directory },
    });
    const auditorSessionID = created.data?.id;
    if (auditorSessionID === undefined) {
      throw new Error(responseFailure('auditor side session create failed', created));
    }
    // Self-suppression (review iteration 2, HIGH): register the side
    // session BEFORE prompting — from this moment its bus events must
    // not re-enter the hooks (see `auditorSessionIds`).
    auditorSessionIds.add(auditorSessionID);
    // Best-effort delete of the ephemeral side session, fail-open in
    // its own try/catch (review finding #10): a delete failure logs
    // and never fails the audit — and never masks the original error
    // when invoked from a failure path below.
    const deleteSideSession = async (): Promise<void> => {
      try {
        const deleted = await client.session.delete({ path: { id: auditorSessionID } });
        if (deleted.error !== undefined && deleted.error !== null) {
          log.error(responseFailure('auditor side session delete failed', deleted));
        }
      } catch (error) {
        log.error(`auditor side session delete failed open: ${errorText(error)}`);
      }
    };
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const body: PromptBodyWithVariant = {
        model: { providerID: identity.providerID, modelID: identity.modelID },
        parts: [{ type: 'text', text: prompt }],
        // FR-100: the audit prompt is self-contained — no tools.
        tools: SIDE_SESSION_TOOLS,
      };
      if (config.auditorVariant !== undefined) {
        body.variant = config.auditorVariant;
      }
      const promptCall = client.session.prompt({
        path: { id: auditorSessionID },
        query: { directory },
        body,
      });
      // FR-101: bound the prompt, raced the same way the repair
      // invoker is. A late rejection of the losing prompt promise
      // must not surface as an unhandled rejection.
      promptCall.catch(() => {});
      const boundedMs = Math.max(1, timeoutMs);
      const prompted = await Promise.race([
        promptCall,
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => {
            // Stop the server-side generation before the delete below;
            // best effort, never masks the timeout error.
            void Promise.resolve()
              .then(() => client.session.abort({ path: { id: auditorSessionID } }))
              .catch((error: unknown) => log.error(`auditor side session abort failed open: ${errorText(error)}`));
            reject(new Error(`auditor side session timed out after ${boundedMs}ms`));
          }, boundedMs);
          // Ref'd on purpose (Node 22.18 floor): an unref'd timer does not
          // keep the event loop alive, so with a hung prompt transport it is
          // the only pending handle and the loop drains before the rejection
          // is delivered. The finally clears it on every path.
        }),
      ]);
      if (prompted.data === undefined) {
        throw new Error(responseFailure('auditor side session prompt failed', prompted));
      }
      if (prompted.data.info.error !== undefined) {
        throw new Error(`auditor side session message error: ${errorText(prompted.data.info.error)}`);
      }
      const text = extractResponseText(prompted.data.parts);
      if (text === '') {
        throw new Error('auditor side session returned no response text');
      }
      // Success path: delete exactly once, now that the audit result
      // is secured (text extracted).
      await deleteSideSession();
      return text;
    } catch (error) {
      // Failure paths delete too (review iteration 2, MEDIUM
      // resource-leak finding): prompt transport rejection, missing
      // prompt data, in-band message error, and empty extracted text
      // all used to throw past the delete — in the designed
      // degradation mode (unauthenticated auditor) every audit takes
      // a failure path, leaking one stored session per audit. Delete
      // best-effort, then rethrow so runPeerAudit's fail-open path
      // (FR-005) records the original error as before.
      await deleteSideSession();
      throw error;
    } finally {
      if (timer !== undefined) {
        clearTimeout(timer);
      }
      // Discard the self-suppression registration with the session
      // itself: once deleted, the side session no longer exists, so
      // no further events can carry this ID.
      auditorSessionIds.delete(auditorSessionID);
    }
  }
}

/**
 * Builds the tool-arg repair model adapter: each call creates a dedicated
 * side session (never the supervised conversation) and prompts it with the
 * configured repair model, mirroring `createInvokeModel`'s call shapes —
 * self-suppression registered before prompting, the side session deleted
 * on every exit path, and transport failures rejecting so
 * `repairToolArgs`'s fail-open path records them. Differs from the auditor
 * adapter in two ways: the prompt is bounded by `timeoutMs` (a repair must
 * not stall the tool call it guards; the timeout promise wins the race and
 * the losing prompt promise has a no-op catch attached so a late transport
 * failure cannot surface as an unhandled rejection), and there is no
 * variant tier.
 *
 * @param client The plugin input's OpenCode HTTP client.
 * @param directory The project directory scoping the side session.
 * @param logger The plugin logger (server log).
 * @returns The invoker driving the repair side session.
 */
export function createRepairInvoker(
  client: PluginInput['client'],
  directory: string,
  logger?: PluginLogger
): (prompt: string, model: string, timeoutMs: number) => Promise<string> {
  const log = logger ?? silentPluginLogger;
  return async (prompt: string, model: string, timeoutMs: number): Promise<string> => {
    const identity = splitModelSlug(model);
    if (identity === null) {
      throw new Error(`repair model '${model}' is not a <provider>/<model-id> slug`);
    }
    const created = await client.session.create({
      body: { title: `supervisor-repair @ ${model}` },
      query: { directory },
    });
    const repairSessionID = created.data?.id;
    if (repairSessionID === undefined) {
      throw new Error(responseFailure('repair side session create failed', created));
    }
    // Self-suppression before prompting, mirroring `createInvokeModel`.
    auditorSessionIds.add(repairSessionID);
    // Best-effort delete of the ephemeral side session, fail-open.
    const deleteSideSession = async (): Promise<void> => {
      try {
        const deleted = await client.session.delete({ path: { id: repairSessionID } });
        if (deleted.error !== undefined && deleted.error !== null) {
          log.error(responseFailure('repair side session delete failed', deleted));
        }
      } catch (error) {
        log.error(`repair side session delete failed open: ${errorText(error)}`);
      }
    };
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const boundedMs = Math.max(1000, timeoutMs);
      const promptCall = client.session.prompt({
        path: { id: repairSessionID },
        query: { directory },
        body: {
          model: { providerID: identity.providerID, modelID: identity.modelID },
          parts: [{ type: 'text', text: prompt }],
          // FR-100: the repair prompt is self-contained — no tools.
          tools: SIDE_SESSION_TOOLS,
        },
      });
      // A late rejection of the losing prompt promise must not surface as
      // an unhandled rejection after the timeout already settled the race.
      promptCall.catch(() => {});
      const prompted = await Promise.race([
        promptCall,
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error(`repair side session timed out after ${boundedMs}ms`)), boundedMs);
          // Ref'd on purpose, same as the auditor race (Node 22.18 floor):
          // the finally clears it on every path.
        }),
      ]);
      if (prompted.data === undefined) {
        throw new Error(responseFailure('repair side session prompt failed', prompted));
      }
      if (prompted.data.info.error !== undefined) {
        throw new Error(`repair side session message error: ${errorText(prompted.data.info.error)}`);
      }
      const text = extractResponseText(prompted.data.parts);
      if (text === '') {
        throw new Error('repair side session returned no response text');
      }
      await deleteSideSession();
      return text;
    } catch (error) {
      await deleteSideSession();
      throw error;
    } finally {
      if (timer !== undefined) {
        clearTimeout(timer);
      }
      auditorSessionIds.delete(repairSessionID);
    }
  };
}

// ── Steer target (FR-112) ─────────────────────────────────────────

/**
 * The agent and model a steering prompt runs under (FR-112): those of
 * the session's latest user message. Either may be absent when
 * unknown; `promptAsync` then falls back to OpenCode's defaults.
 */
interface SteerTarget {
  agent?: string;
  model?: { providerID: string; modelID: string };
}

/**
 * Picks the agent and model of the newest user message in a message
 * list (FR-112, design D2). Pure; odd entries are skipped.
 *
 * @param messages Session messages in chronological order.
 * @returns The newest user message's agent and model, or an empty target.
 */
export function steerTargetFromMessages(messages: unknown): SteerTarget {
  if (!Array.isArray(messages)) {
    return {};
  }
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const info = (messages[index] as { info?: unknown } | null)?.info as
      | { role?: unknown; agent?: unknown; model?: { providerID?: unknown; modelID?: unknown } }
      | undefined;
    if (info === undefined || info === null || info.role !== 'user') {
      continue;
    }
    const target: SteerTarget = {};
    if (typeof info.agent === 'string' && info.agent !== '') {
      target.agent = info.agent;
    }
    const model = info.model;
    if (
      model !== undefined &&
      model !== null &&
      typeof model.providerID === 'string' &&
      model.providerID !== '' &&
      typeof model.modelID === 'string' &&
      model.modelID !== ''
    ) {
      target.model = { providerID: model.providerID, modelID: model.modelID };
    }
    return target;
  }
  return {};
}

// ── Critique delivery (task 3.3; FR-007/FR-008, spike 1.2) ────────

/** One failed-audit critique bound for the supervised session. */
interface CritiqueDeliveryRequest {
  /** The supervised session that produced the failed step. */
  sessionID: string;
  /** The auditor's critique, carried verbatim under the framing prefix. */
  critique: string;
  /** Failure classification (design D3); the caller defaults absent severity to minor. */
  severity: AuditSeverity;
  /** Resolved hook config supplying the maxRegenerations bound. */
  config: HookConfig;
  /** The session's live state — critiqueCount and critiqueLog write through. */
  state: SessionState;
}

/**
 * Frames a critique for delivery (spike 1.2): a minimal, consistent
 * corrective prefix so the user-role synthetic message reads as an
 * audit finding to address rather than a fresh user request. The
 * critique itself is carried verbatim.
 *
 * @param critique The auditor's critique.
 * @returns The text of the delivered synthetic user part.
 */
function critiqueMessage(critique: string): string {
  return `[supervisor] audit finding — correct the failed step and continue:\n${critique}`;
}

/**
 * Builds the critique-delivery boundary (task 3.3) bound to the plugin
 * input's client, mirroring `createInvokeModel`'s binding. Minor
 * failures steer the supervised session's next turn (FR-007); severe
 * failures interrupt first (FR-008) — `session.abort` MUST precede the
 * delivery or it kills the corrective turn it exists to start
 * (spike 1.2). Both severities deliver through `session.promptAsync`
 * (the 204 fire-and-forget call — never the sync `session.prompt`,
 * whose HTTP response stays open for the whole steered turn) as a
 * synthetic-marked user part: V1 has no delivery option, so steer is
 * emergent (spike 1.2).
 *
 * The bound: `maxRegenerations` caps the whole intervention per
 * session — the severe abort AND the delivered critique. Critique
 * turns emit new reasoning parts that re-enter the audit pipeline, so
 * the cap is the loop guard; the live smoke test (design.md,
 * FR-008 side finding) observed the unbounded-abort wedge — after the
 * bound was spent, markers re-quoted from history kept triggering
 * aborts every turn with no escape — so the same knob now bounds the
 * abort too (decision amendment, review findings #2/#8). Over the
 * bound a severe finding neither aborts nor delivers: it is recorded
 * in `critiqueLog` as withheld (FR-015). The delivery slot is
 * reserved immediately after the bound check, before ANY await, on
 * every path (review iteration 2, MEDIUM: the `event` hook is
 * fire-and-forget and audits run concurrently, so check-and-reserve
 * must be atomic — the old severe path let two concurrent findings
 * both pass the check before either incremented). Slot release on
 * delivery failure is asymmetric: the MINOR path releases (no side
 * effect fired — only delivered critiques count), while the SEVERE
 * path keeps the slot once the abort has been attempted — the
 * intervention (interrupt) already fired, and releasing it would let
 * persistent promptAsync failures with succeeding aborts recur
 * without spending the bound, contradicting the bounded-intervention
 * amendment above. Either way the failed critique is recorded as
 * withheld; the log itself is storage-bounded to
 * `CRITIQUE_RETENTION_CAP` (FR-017; design D3 retention — deeper than
 * the memo render cap so recall reaches further; most-recent, via
 * `appendBounded`) so long sessions cannot grow it without limit.
 *
 * Never rejects (FR-005): transport rejections and in-band response
 * errors fail open — logged and recorded as undelivered — because the
 * `event` hook must not reject. `promptAsync`'s 204 means accepted,
 * not delivered; server-side fork failures surface as Event.Error bus
 * events, an accepted fail-open gap (spike 1.2).
 *
 * @param client The plugin input's OpenCode HTTP client.
 * @param logger The plugin logger (server log, FR-052).
 * @returns The delivery function the event hook awaits per failed audit.
 */
function createCritiqueDelivery(
  client: PluginInput['client'],
  logger: PluginLogger,
  sessions: {
    /** The session's parent ID, or null for a root session (FR-072). */
    resolveParent: (sessionID: string) => Promise<string | null>;
    /** The agent and model the steer runs under (FR-112). */
    resolveSteerTarget: (sessionID: string, state: SessionState) => Promise<SteerTarget>;
  }
): (request: CritiqueDeliveryRequest) => Promise<void> {
  return async ({ sessionID, critique, severity, config, state }) => {
    // FR-111 (design D1): a subagent session is not steered or aborted.
    // Its parent is usually blocked on a sync `session.prompt` (OpenCode
    // `task`, or another plugin's `session.create({ parentID })` child):
    // an abort resolves that prompt with MessageAbortedError, and a steer
    // replaces the reply the parent reads. The critique is kept as
    // withheld so the memo still shows it, and spends no bound slot. The
    // tool guard still blocks severe findings at execution. Checked
    // before the bound so check-and-reserve below stays await-free.
    if ((await sessions.resolveParent(sessionID)) !== null) {
      appendBounded(state.critiqueLog, { text: critique, severity, delivered: false }, CRITIQUE_RETENTION_CAP);
      logger.info(
        `session ${sessionID} is a subagent session; ${severity} critique recorded without abort or steer`
      );
      return;
    }
    // FR-007: at most maxRegenerations interventions per session — the
    // bound governs the whole intervention (abort AND steer). Decision
    // amendment (review findings #2/#8, smoke-test FR-008 side finding):
    // the abort previously fired unconditionally even over the bound, so
    // markers re-quoted from history kept interrupting every turn after
    // the bound was spent, wedging the session. Over the bound a severe
    // finding MUST NOT abort and MUST NOT deliver — the critique is
    // recorded as withheld (FR-015) and the delivery returns. The slot
    // reservation below follows this check immediately, before any
    // await, so check-and-reserve stays atomic under concurrent audits.
    if (state.critiqueCount >= config.maxRegenerations) {
      appendBounded(state.critiqueLog, { text: critique, severity, delivered: false }, CRITIQUE_RETENTION_CAP);
      logger.warn(
        `critique bound (${config.maxRegenerations}) reached for session ${sessionID}; ` +
          'critique recorded without delivery'
      );
      return;
    }
    // Reserve the delivery slot immediately after the bound check,
    // before ANY await, on every path (review iteration 2, MEDIUM):
    // the event hook is fire-and-forget and audits run concurrently,
    // so a reservation deferred past the severe abort's await let
    // two concurrent findings both pass the bound check. From here
    // the slot is spent; the release rules in the catch below are
    // asymmetric.
    state.critiqueCount += 1;
    // FR-008: severe findings interrupt first, before the delivery —
    // an abort after delivery kills the corrective turn (spike 1.2).
    // Under the bound only (the check above has already returned);
    // the tool guard separately blocks execution of severe findings,
    // so a spent bound still leaves that protection active.
    if (severity === 'severe') {
      try {
        const aborted = await client.session.abort({ path: { id: sessionID } });
        if (aborted.error !== undefined && aborted.error !== null) {
          // In-band HTTP error (the SDK resolves these rather than
          // rejecting); fail open — the delivery below is still attempted.
          logger.error(responseFailure('session abort failed', aborted));
        }
      } catch (error) {
        logger.error(`session abort failed open: ${errorText(error)}`);
      }
    }
    try {
      // FR-112: run the steer under the session's own agent and model.
      const target = await sessions.resolveSteerTarget(sessionID, state);
      const delivered = await client.session.promptAsync({
        path: { id: sessionID },
        body: { ...target, parts: [{ type: 'text', text: critiqueMessage(critique), synthetic: true }] },
      });
      if (delivered.error !== undefined && delivered.error !== null) {
        throw new Error(responseFailure('critique delivery failed', delivered));
      }
      // FR-015: record the delivered critique; the log itself is
      // storage-bounded to CRITIQUE_RETENTION_CAP (FR-017; design D3).
      appendBounded(state.critiqueLog, { text: critique, severity, delivered: true }, CRITIQUE_RETENTION_CAP);
    } catch (error) {
      // Transport failure (FR-005 fail-open): record the attempt as
      // withheld so the memo can still surface it. Slot release is
      // asymmetric (review iteration 2): the MINOR path releases the
      // reserved slot — no side effect fired, only delivered critiques
      // count; the SEVERE path keeps it — once the abort has been
      // attempted the intervention (interrupt) already fired, and
      // releasing the slot would let persistent promptAsync failures
      // with succeeding aborts recur without spending the bound,
      // contradicting the "whole intervention is bounded" amendment.
      if (severity !== 'severe') {
        state.critiqueCount -= 1;
      }
      appendBounded(state.critiqueLog, { text: critique, severity, delivered: false }, CRITIQUE_RETENTION_CAP);
      logger.error(`critique delivery failed open: ${errorText(error)}`);
    }
  };
}

// ── Experimental hook registration (D-risk "wrap registration, degrade") ──

/**
 * Hook name for the experimental message-list transform (FR-016 memo
 * injection). Wire-verified against OpenCode 1.19.0: payload mutations
 * to `output.messages` reach the model request, while
 * `experimental.chat.system.transform` mutations are discarded by that
 * build (see openspec/changes/audit-supervisor/design.md FR-016).
 */
const MESSAGES_TRANSFORM_HOOK = 'experimental.chat.messages.transform';

/**
 * Structural handler type for the experimental messages-transform
 * hook, deliberately NOT derived from `Hooks['experimental...']`: an
 * installed `@opencode-ai/plugin` whose typings drop the experimental
 * key must not break this module. The payload carries the session's
 * message list; the handler communicates by in-place mutation
 * (appending the memo message).
 */
type MessagesTransformHandler = (
  input: unknown,
  output: { messages?: unknown[] }
) => Promise<void>;

/**
 * Registers the experimental messages-transform hook through a widened
 * record inside a guarded feature check, so registration degrades
 * gracefully (D-risk "wrap registration, degrade"): a typings or
 * runtime version without the hook loads this plugin memo-less rather
 * than failing, a host that never dispatches the key leaves it inert,
 * and any registration failure is contained — the memo is an
 * enhancement, never a load requirement (fail-open supervision).
 *
 * @param hooks The hook map being assembled by `server`.
 * @param handler The memo-injection handler (FR-016).
 */
function registerMessagesTransform(hooks: Hooks, handler: MessagesTransformHandler): void {
  try {
    if (typeof handler !== 'function') {
      return;
    }
    (hooks as Record<string, unknown>)[MESSAGES_TRANSFORM_HOOK] = handler;
  } catch {
    // Memo-less degradation; never fail plugin load.
  }
}

// ── Plugin entry (design D1) ───────────────────────────────────────

/**
 * Bound on one directive file (review round 3): a planted oversized
 * file skips as unreadable instead of stalling plugin load.
 */
const MAX_DIRECTIVE_FILE_BYTES = 65536;

/**
 * Loads directive files (FR-026) from
 * `<directory>/.opencode/supervisor/directives/*.md`, sorted by
 * filename for deterministic precedence. A missing directory yields
 * no files silently — directive-less projects keep 2.1.0 behavior —
 * while an unreadable directory or file is skipped with a returned
 * warning (fail-open, FR-032; review round 1: a blanket catch hid
 * per-file failures and dropped the whole set; review round 2: the
 * warnings are RETURNED rather than logged, so the caller can defer
 * them past the bootstrap listener-down window; review round 3: each
 * read is bounded and non-blocking via `readBoundedFile`, so a
 * planted oversized or non-regular file cannot stall load). I/O lives
 * here in the hook layer (design D3); parsing is pure in
 * src/directives.ts.
 */
const loadDirectiveFiles = (
  directory: string
): { files: { name: string; content: string }[]; warnings: string[] } => {
  const warnings: string[] = [];
  const directivesDir = path.join(directory, '.opencode', 'supervisor', 'directives');
  let entries;
  try {
    entries = fs.readdirSync(directivesDir, { withFileTypes: true });
  } catch (error) {
    // ENOENT = no directives configured (expected, stays silent);
    // anything else is a real read problem worth surfacing.
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
      warnings.push(`directive directory unreadable (${errorText(error)}); no file directives loaded`);
    }
    return { files: [], warnings };
  }
  // Codepoint sort (review round 1): localeCompare depends on the
  // ambient locale, which made memo order and cap survival
  // nondeterministic across environments (FR-026 determinism).
  const sorted = entries
    .filter((entry) => entry.isFile() && entry.name.endsWith('.md'))
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  // FR-079: the file cap applies at read time — files past it are
  // never read or parsed, so they cannot warn individually.
  if (sorted.length > MAX_DIRECTIVE_FILES) {
    warnings.push(
      `${sorted.length - MAX_DIRECTIVE_FILES} directive file(s) beyond the read cap of ${MAX_DIRECTIVE_FILES} not read`
    );
  }
  const files: { name: string; content: string }[] = [];
  for (const entry of sorted.slice(0, MAX_DIRECTIVE_FILES)) {
    // Review round 3: the read is bounded and non-blocking — a
    // planted oversized or non-regular directive file (a FIFO stalls
    // a plain open) skips as unreadable instead of stalling load.
    const { text, error } = readBoundedFile(
      path.join(directivesDir, entry.name),
      MAX_DIRECTIVE_FILE_BYTES,
      'directive file'
    );
    if (error !== null) {
      warnings.push(`directive file '${entry.name}' unreadable (${error}); skipped`);
    } else if (text !== null) {
      files.push({ name: entry.name, content: text });
    } else {
      warnings.push(`directive file '${entry.name}' unreadable (vanished); skipped`);
    }
  }
  return { files, warnings };
};

/**
 * FR-131 runtime probe for the bounded read (task 4.2): whether this
 * runtime's `fs.openSync` accepts the `O_NONBLOCK` flag. Initialized
 * from the flag constant's presence and demoted on first use when a
 * flagged open fails where a plain open reaches the filesystem — the
 * restricted-Node case design D6 guards against. Exported, like
 * `configPathState`, so tests can read the memo and force the fallback
 * branch on hosts — Bun, Node on Linux — whose `openSync` accepts the
 * flag; `forceOpenNonblocking` null leaves the probe in charge.
 */
export const boundedReadState = {
  openNonblocking: typeof fs.constants.O_NONBLOCK === 'number',
  forceOpenNonblocking: null as boolean | null,
};

/**
 * Records the probe's negative result — this runtime rejects
 * `O_NONBLOCK` — so later bounded reads open plain directly instead of
 * paying the failed flagged attempt on every read. Skipped while a test
 * forces the probe, keeping the override authoritative.
 */
const demoteNonblockingOpen = (): void => {
  if (boundedReadState.forceOpenNonblocking === null) {
    boundedReadState.openNonblocking = false;
  }
};

/**
 * Opens one file for the bounded read under the FR-131 probe: tries the
 * non-blocking open first — a FIFO or device planted at a guarded path
 * must fail, not stall the event loop — and falls back to a plain open
 * when the runtime has no `O_NONBLOCK` (the constant is missing, or the
 * flagged open fails where a plain open reaches the filesystem). The
 * caller's stat-then-bounded-read applies to the returned descriptor
 * either way; only the anti-stall hardening degrades on the fallback.
 * An absent file (ENOENT) reports `absent`, never an error.
 *
 * @param filePath Absolute path to open.
 * @returns The open descriptor, or the absent/error outcome for the
 *   caller to report; `fd` null means nothing was opened.
 */
const openBoundedDescriptor = (filePath: string): BoundedOpen => {
  if (!nonblockingOpenEnabled()) {
    return openPlainDescriptor(filePath, false);
  }
  const attempt = openNonblockingDescriptor(filePath);
  // A flagged failure falls back to the plain open, which attributes it.
  return 'opened' in attempt ? attempt.opened : openPlainDescriptor(filePath, true);
};

/** One bounded-read open outcome; `fd` null means nothing was opened. */
type BoundedOpen = { fd: number | null; absent: boolean; error: string | null };

/** Whether an fs error means the path does not exist (ENOENT). */
const isMissingFileError = (error: unknown): boolean =>
  (error as NodeJS.ErrnoException).code === 'ENOENT';

/**
 * Whether the bounded read tries the non-blocking open: the test
 * override or the FR-131 probe allows it, and the runtime defines the
 * `O_NONBLOCK` constant.
 */
const nonblockingOpenEnabled = (): boolean =>
  (boundedReadState.forceOpenNonblocking ?? boundedReadState.openNonblocking) &&
  typeof fs.constants.O_NONBLOCK === 'number';

/**
 * The flagged (`O_NONBLOCK`) open. An absent file is the file's own
 * answer — the flagged open reached the filesystem — so it is an
 * outcome; any other failure is returned for the plain-open fallback.
 */
const openNonblockingDescriptor = (
  filePath: string
): { opened: BoundedOpen } | { failure: unknown } => {
  try {
    return {
      opened: {
        fd: fs.openSync(filePath, fs.constants.O_RDONLY | fs.constants.O_NONBLOCK),
        absent: false,
        error: null,
      },
    };
  } catch (error) {
    return isMissingFileError(error) ? { opened: { fd: null, absent: true, error: null } } : { failure: error };
  }
};

/**
 * The plain open, directly or as the fallback after a flagged failure
 * (`flaggedFailed`). When the plain open reaches the filesystem where
 * the flagged one failed, the runtime rejects the flag (FR-131), not
 * the file, so the probe is demoted.
 */
const openPlainDescriptor = (filePath: string, flaggedFailed: boolean): BoundedOpen => {
  try {
    const fd = fs.openSync(filePath, fs.constants.O_RDONLY);
    if (flaggedFailed) demoteNonblockingOpen();
    return { fd, absent: false, error: null };
  } catch (error) {
    return plainOpenFailure(error, flaggedFailed);
  }
};

/**
 * Maps a plain-open failure to its outcome. Absence still demotes the
 * probe after a flagged failure (the plain open reached the
 * filesystem). Any other error is the file's own answer whether the
 * flagged failure was the flag or the file; it is reported and the
 * probe left untouched — the failure cannot be attributed.
 */
const plainOpenFailure = (error: unknown, flaggedFailed: boolean): BoundedOpen => {
  if (!isMissingFileError(error)) {
    return { fd: null, absent: false, error: errorText(error) };
  }
  if (flaggedFailed) demoteNonblockingOpen();
  return { fd: null, absent: true, error: null };
};

/**
 * Reads the engineer's approval records (FR-044) from
 * `<directory>/.opencode/supervisor/approvals.json`, fresh, for
 * a call that just matched an approve gate — approvals and
 * revocations take effect on the next matching call without a
 * restart. An absent file is the empty record set (absence is
 * the unapproved state, not an error); any other read failure,
 * or a parse failure inside `parseApprovals`, returns as an
 * error string so the gate can fail closed (FR-045) instead of
 * silently dissolving. I/O lives here (design D1); parsing and
 * matching are pure in src/gates.ts.
 */
/**
 * Bounded single-descriptor read (review round 1, LOW): opens the file
 * once and fstats the descriptor, so the size bound and the read apply
 * to the same file — a path swapped between stat and read (TOCTOU)
 * cannot slip an oversized file past the bound. An absent file is
 * reported as absent (absence is a state, not an error); an oversized
 * file reports the bound error with `what` naming the file kind; any
 * other failure returns its error text. Review round 3: the open is
 * non-blocking where the runtime allows it, and non-regular files — a
 * FIFO planted at a guarded path would stall a plain open forever —
 * report 'not a regular file' instead of hanging the event loop.
 * FR-131 (task 4.2): where the runtime has no non-blocking open,
 * `openBoundedDescriptor` falls back to a plain open and this
 * stat-then-read stays truly bounded — at most `maxBytes` bytes are
 * ever allocated or read, never `readFileSync`-then-check-size — so
 * the byte bound and error-value contract hold on both branches.
 *
 * @param filePath Absolute path to read.
 * @param maxBytes The inclusive upper bound on bytes read.
 * @param what Name of the file kind, for error messages.
 * @returns The text read, or an error string; both null means absent.
 */
const readBoundedFile = (
  filePath: string,
  maxBytes: number,
  what: string
): { text: string | null; error: string | null } => {
  const opened = openBoundedDescriptor(filePath);
  if (opened.fd === null) {
    return { text: null, error: opened.absent ? null : opened.error };
  }
  try {
    const stats = fs.fstatSync(opened.fd);
    if (!stats.isFile()) {
      return { text: null, error: `${what} is not a regular file` };
    }
    if (stats.size > maxBytes) {
      return {
        text: null,
        error: `${what} is ${stats.size} bytes, exceeding the ${maxBytes}-byte read bound`,
      };
    }
    const buffer = Buffer.alloc(stats.size);
    let read = 0;
    while (read < stats.size) {
      const count = fs.readSync(opened.fd, buffer, read, stats.size - read, read);
      if (count === 0) break;
      read += count;
    }
    return { text: buffer.toString('utf8'), error: null };
  } catch (error) {
    return { text: null, error: errorText(error) };
  } finally {
    fs.closeSync(opened.fd);
  }
};

// normalizePathToken and hasProtectedSegmentRun now live in
// src/tool-guard.ts (review round 4) beside checkProtectedState.

const readApprovals = (directory: string): { records: ApprovalRecord[]; error: string | null } => {
  const approvalsPath = path.join(directory, '.opencode', 'supervisor', 'approvals.json');
  // Bounded read (FR-045): a planted oversized file fails closed
  // instead of stalling the event loop.
  const { text, error } = readBoundedFile(approvalsPath, MAX_APPROVALS_FILE_BYTES, 'approvals file');
  if (error !== null || text === null) {
    return { records: [], error };
  }
  return parseApprovals(text);
};

/**
 * Reads the engineer's external-access grants (FR-083, external-access
 * design D4) from `<directory>/.opencode/supervisor/external-access.json`,
 * fresh, for a gated call no session grant covers — grants and
 * revocations apply on the next call. Mirrors `readApprovals`: an
 * absent file is no grants; a read or parse error returns as an error
 * string so the gate fails closed. Parsing lives in
 * src/external-access.ts.
 */
const readExternalGrants = (directory: string, home: string): { grants: ExternalGrant[]; error: string | null } => {
  const { text, error } = readBoundedFile(
    path.join(directory, EXTERNAL_GRANTS_FILE),
    MAX_EXTERNAL_GRANTS_FILE_BYTES,
    'external-access grants file'
  );
  if (error !== null || text === null) {
    return { grants: [], error };
  }
  return parseExternalGrants(text, home);
};

/**
 * Reads one supervisor config file (FR-057), mirroring `readApprovals`:
 * a size-bounded read (a planted oversized file is skipped with an
 * error rather than stalling the event loop), an absent file is simply
 * absent (absence is the unconfigured state, not an error), and any
 * other read or parse failure returns as an error string so the caller
 * can warn once and skip the tier. I/O lives here (design D1); parsing
 * and validation are pure in src/config-file.ts.
 *
 * @param configPath Absolute path to the config file.
 * @returns The validated config subset, or an error string.
 */
const readSupervisorConfigFile = (configPath: string): ParsedSupervisorConfig => {
  const { text, error } = readBoundedFile(configPath, MAX_CONFIG_FILE_BYTES, 'config file');
  if (error !== null || text === null) {
    return { config: {}, error };
  }
  return parseSupervisorConfigFile(text);
};

/**
 * Resolves the global user-level config path (FR-057):
 * `${XDG_CONFIG_HOME}/opencode/supervisor/config.json`, falling back to
 * `~/.config/opencode/supervisor/config.json` when XDG_CONFIG_HOME is
 * unset or empty.
 *
 * @returns Absolute path to the global config file.
 */
/**
 * The global config path under the home directory, ignoring
 * XDG_CONFIG_HOME (FR-075, design D6): consulted for the guard lock
 * when XDG_CONFIG_HOME points elsewhere.
 */
const homeSupervisorConfigPath = (): string =>
  path.join(configPathState.accountHome(), '.config', 'opencode', 'supervisor', 'config.json');

/**
 * The account's home directory from the OS user database, not `HOME`
 * (FR-075): per-directory env tooling can set `HOME` as easily as
 * XDG_CONFIG_HOME. Exported so tests can point it at a fixture.
 */
export const configPathState = {
  accountHome: (): string => {
    try {
      return userInfo().homedir;
    } catch {
      return homedir();
    }
  },
};

const globalSupervisorConfigPath = (): string => {
  // Review round 4 (LOW): a relative XDG_CONFIG_HOME is ignored the
  // same as an unset one — path.join would otherwise rebase the
  // config path onto the plugin process's cwd.
  const xdg = process.env.XDG_CONFIG_HOME;
  const configRoot =
    xdg !== undefined && xdg.trim() !== '' && path.isAbsolute(xdg)
      ? xdg
      : path.join(homedir(), '.config');
  return path.join(configRoot, 'opencode', 'supervisor', 'config.json');
};

/**
 * Plugin server (design D1): assembles the hook map. The `event` hook
 * runs the full supervision path (tasks 3.2–3.3): synchronous dedupe →
 * strip → deterministic invariants → side-session peer audit →
 * verified-trace recording on pass, bounded critique delivery on
 * failure (steer for minor, interrupt + steer for severe). Task 3.4
 * wires the remaining supervision inputs and outputs: `chat.message`
 * captures the session goal (FR-013), `tool.execute.after` logs
 * bounded solved items (FR-014), and the experimental system
 * transform injects the supervision memo (FR-016). The tool guard
 * (task 3.5) enforces FR-009..FR-012 against the session's live
 * verified trace. Every hook is present, typed, and non-throwing,
 * except the tool guard's sanctioned block throw (spike 1.3).
 *
 * @param input The plugin input (OpenCode HTTP client, project context).
 * @param options Tuple-registration options (`[path, options]` in the
 *   `plugin` array): `options.directives` appends engineer directives
 *   after the file sources (FR-026), and `options.config` carries the
 *   options config tier (FR-056).
 * @returns The registered hooks.
 */
const server = async (input: PluginInput, options?: PluginOptions): Promise<Hooks> => {
  hostRuntime = 'v1';
  // FR-052: every plugin log line routes through the server log. The
  // plugin runs inside the OpenCode server process, whose stdout/stderr
  // is the TUI terminal — console calls corrupt the display; the /log
  // endpoint files entries under the 'opencode-supervisor' service tag
  // instead. Fire-and-forget (FR-053): a listener that is not up yet at
  // bootstrap absorbs the loss.
  const logger = createPluginLogger(input.client);
  // FR-103: two copies of the plugin for one directory (say the npm
  // package in the global config and a local checkout in the project
  // config) each run every hook — duplicate audits and guards. Say so.
  const otherCopies = registerPluginLoad(input.directory, import.meta.url);
  if (otherCopies.length > 0) {
    logger.warn(
      `opencode-supervisor is loaded more than once for ${input.directory} (this copy: ${import.meta.url}; already running: ${otherCopies.join(', ')}). Remove one entry from the "plugin" arrays in your global and project opencode config.`
    );
  }
  // Engineer console (FR-026..FR-032): directives are static policy
  // loaded once per plugin start — not per-session state. Files come
  // from `.opencode/supervisor/directives/*.md` in the project
  // directory; tuple registration can add `options.directives`
  // entries after them (D1). Loading is fail-open throughout
  // (FR-032): unreadable directories yield no files, malformed files
  // and invalid rules degrade to warnings, and the combined set is
  // bounded to MAX_DIRECTIVES.
  const { files: directiveFiles, warnings: directiveFileWarnings } = loadDirectiveFiles(input.directory);
  const parsedFiles = parseDirectives(directiveFiles);
  const parsedOptions = parseOptionsDirectives(options?.directives);
  const allDirectives = [...parsedFiles.directives, ...parsedOptions.directives];
  const directives: Directive[] = allDirectives.slice(0, MAX_DIRECTIVES);
  const directiveWarnings = [
    ...parsedFiles.warnings,
    ...parsedOptions.warnings,
    ...(allDirectives.length > MAX_DIRECTIVES
      ? [`${allDirectives.length - MAX_DIRECTIVES} directive(s) beyond the cap of ${MAX_DIRECTIVES} dropped`]
      : []),
  ];
  // D6: compiled enforcement feeds the tool guard (FR-028); the
  // rendered advisory feeds the peer-audit prompt (FR-031).
  const { enforcement, warnings: compileWarnings } = compileEnforcement(directives);
  // D1/D6: approve and review gates compile from the same
  // directive set (FR-043..FR-048); their warnings join the
  // load-time stream.
  const { gates: compiledGates, warnings: gateWarnings } = compileGates(directives);
  // FR-029: trigger globs compile once here, not per guarded call.
  const compiledTriggers = compileTriggers(directives);
  const directivesAdvisory = renderDirectivesAdvisory(directives);
  // Deferred bootstrap warnings (review round 1, MEDIUM): warnings
  // collected during server() fire into the listener-down window,
  // where fire-and-forget delivery (FR-053) loses them and dedupe
  // (FR-054) would suppress the repeat. They queue here and flush at
  // first-hook time in `buildConfig` — the identity-line precedent
  // (design D3), when the HTTP listener is reliably up.
  const bootstrapWarnings = [
    ...directiveFileWarnings,
    ...directiveWarnings,
    ...compileWarnings,
    ...gateWarnings,
  ];
  let bootstrapFlushed = false;
  // FR-076: legacy 1.x OPENCODE_AUDITOR_* names are detected (never
  // read) so a silent fallback to defaults after the 2.0.0 rename is
  // observable — e.g. a stale BLOCK_REWARD_HACKING=false re-arming the
  // guard without explanation.
  const legacyWarning = legacyEnvWarning(detectLegacyEnvNames(process.env));
  if (legacyWarning !== null) {
    bootstrapWarnings.push(legacyWarning);
  }
  // FR-057: file config tiers, read once per plugin start. An absent
  // file is the unconfigured state (silent); a present-but-invalid
  // file is skipped with one warning — the tier dissolves, lower tiers
  // and defaults remain in effect (fail-open, mirroring FR-032).
  const projectFile = readSupervisorConfigFile(
    path.join(input.directory, '.opencode', 'supervisor', 'config.json')
  );
  if (projectFile.error !== null) {
    bootstrapWarnings.push(`project supervisor config file ignored: ${projectFile.error}`);
  }
  // FR-075 (design D6): XDG_CONFIG_HOME can be set by a repository's
  // per-directory env tooling, so it must not escape the lock. When it
  // points away from the home-directory file and that file locks, the
  // home-directory file is the global tier.
  const globalPath = globalSupervisorConfigPath();
  const homePath = homeSupervisorConfigPath();
  let globalFile = readSupervisorConfigFile(globalPath);
  if (globalPath !== homePath && globalFile.config.lockGuards !== true) {
    const homeFile = readSupervisorConfigFile(homePath);
    if (homeFile.config.lockGuards === true) {
      bootstrapWarnings.push(
        `XDG_CONFIG_HOME points the global supervisor config at ${globalPath}, but ${homePath} sets lockGuards: true; using ${homePath}`
      );
      globalFile = homeFile;
    }
  }
  if (globalFile.error !== null && globalFile.config.lockGuards === true) {
    bootstrapWarnings.push(
      `global supervisor config file ignored except lockGuards: true (the lock fails closed): ${globalFile.error}`
    );
  } else if (globalFile.error !== null) {
    bootstrapWarnings.push(`global supervisor config file ignored: ${globalFile.error}`);
  }
  // FR-056 options tier: `options.config` from tuple registration,
  // validated like the file tiers (a wrong-typed value rejects the
  // whole tier with one warning).
  const optionsParsed = validateSupervisorConfig(
    (options as (PluginOptions & { config?: unknown }) | undefined)?.config ?? {}
  );
  if (optionsParsed.error !== null) {
    bootstrapWarnings.push(`plugin options supervisor config ignored: ${optionsParsed.error}`);
  }
  // FR-073..FR-075 (design D2/D5/D6): profiles and lockGuards are
  // honored only from the global file. Lower-trust tiers lose both
  // keys (with a warning), and under the lock they also lose
  // guard-disabling `false` values and `mode: "repair-only"`. Dropped
  // global profiles warn without rejecting the global file.
  const baseline = lockBaseline(globalFile.config, pluginConfig);
  const guardsLocked = baseline !== null;
  bootstrapWarnings.push(...(globalFile.warnings ?? []).map((w) => `global supervisor config: ${w}`));
  const projectTier = sanitizeNonGlobalTier(projectFile.config, 'project supervisor config file', baseline);
  projectFile.config = projectTier.config;
  const optionsTier = sanitizeNonGlobalTier(optionsParsed.config, 'plugin options supervisor config', baseline);
  bootstrapWarnings.push(...projectTier.warnings, ...optionsTier.warnings);
  const optionsConfig = optionsTier.config;
  if (guardsLocked) {
    for (const name of [ENV_BLOCK_REWARD_HACKING, ENV_REQUIRE_STEP_REFERENCE]) {
      if (envBoolean(name) === false) {
        bootstrapWarnings.push(`environment sets ${name}=false; ignored because the global config sets lockGuards: true`);
      }
    }
    if (pickSupervisorMode(envText(ENV_MODE)) === 'repair-only') {
      bootstrapWarnings.push(`environment sets ${ENV_MODE}=repair-only; ignored because the global config sets lockGuards: true`);
    }
    if (envBoolean(ENV_EXTERNAL_ACCESS) === false) {
      bootstrapWarnings.push(`environment sets ${ENV_EXTERNAL_ACCESS}=false; ignored because the global config sets lockGuards: true`);
    }
    if (pickReadPolicy(envText(ENV_EXTERNAL_ACCESS_READ_POLICY)) === 'allow') {
      bootstrapWarnings.push(
        `environment sets ${ENV_EXTERNAL_ACCESS_READ_POLICY}=allow; ignored because the global config sets lockGuards: true`
      );
    }
  }
  if (baseline !== null) {
    for (const [key, name] of [
      ['maxTimeoutFailOpens', ENV_MAX_TIMEOUT_FAIL_OPENS],
      ['maxCoveredTimeoutFailOpens', ENV_MAX_COVERED_TIMEOUT_FAIL_OPENS],
    ] as const) {
      const value = envNumber(name);
      if (lockRejectsCap(baseline, key, value)) {
        bootstrapWarnings.push(`environment sets ${name}=${value}; ignored because the global config sets lockGuards: true`);
      }
    }
    if (lockRejectsStripMode(baseline, pickStripMode(envText(ENV_STRIP_MODE)))) {
      bootstrapWarnings.push(`environment sets ${ENV_STRIP_MODE}=strict; ignored because the global config sets lockGuards: true`);
    }
    if (baseline.auditorModel !== undefined) {
      for (const name of [ENV_AUDITOR_MODEL, ENV_AUDITOR_VARIANT]) {
        if (envText(name) !== undefined) {
          bootstrapWarnings.push(`environment sets ${name}; ignored because the global config sets lockGuards: true and auditorModel`);
        }
      }
    }
  }
  const profiles = globalFile.config.profiles;
  // FR-072 (design D1/D4): a session's lineage — its own context, then
  // each ancestor's — for profile matching. A parent unknown from
  // session events is looked up once (bounded) and cached; a failed
  // lookup is treated as a root session for that call (fail closed:
  // no inherited grant) but is not cached — it is retried after a
  // backoff, and a session event can still supply the parent.
  const PARENT_LOOKUP_TIMEOUT_MS = 2000;
  const PARENT_LOOKUP_RETRY_MS = 30_000;
  const resolveParent = async (sessionID: string): Promise<string | null> => {
    const state = sessionState.get(sessionID);
    if (state.parentID !== undefined) {
      return state.parentID;
    }
    if (Date.now() < state.parentLookupRetryAt) {
      return null;
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const response = await Promise.race([
        input.client.session.get({ path: { id: sessionID } }),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error('session.get timed out')), PARENT_LOOKUP_TIMEOUT_MS);
          timer.unref?.();
        }),
      ]);
      const data = (response as { data?: { id?: unknown; parentID?: unknown } } | undefined)?.data;
      if (data === undefined || data === null) {
        throw new Error('session.get returned no session');
      }
      // A session event may have recorded the parent while the lookup ran.
      if (state.parentID === undefined) {
        state.parentID = typeof data.parentID === 'string' && data.parentID !== '' ? data.parentID : null;
      }
    } catch {
      state.parentLookupRetryAt = Date.now() + PARENT_LOOKUP_RETRY_MS;
      return state.parentID ?? null;
    } finally {
      if (timer !== undefined) {
        clearTimeout(timer);
      }
    }
    return state.parentID ?? null;
  };
  // FR-112 (design D2): the agent and model a steer runs under — the
  // session's latest user message, as recorded by `chat.message`; when
  // either is unknown, read from the session's recent messages
  // (bounded). Never throws: a failed lookup returns what is known.
  const STEER_TARGET_MESSAGE_LIMIT = 20;
  // A caller that already holds the session's last turn passes its
  // agent and model as `fallback`, so no second fetch is made.
  const resolveSteerTarget = async (
    sessionID: string,
    state: SessionState,
    fallback?: SteerTarget
  ): Promise<SteerTarget> => {
    const known: SteerTarget = {};
    if (state.agent !== undefined) {
      known.agent = state.agent;
    }
    if (state.modelIdentity !== undefined) {
      known.model = { ...state.modelIdentity };
    }
    if (known.agent !== undefined && known.model !== undefined) {
      return known;
    }
    if (fallback !== undefined) {
      const target: SteerTarget = { ...known };
      if (target.agent === undefined && fallback.agent !== undefined) {
        target.agent = fallback.agent;
      }
      if (target.model === undefined && fallback.model !== undefined) {
        target.model = { ...fallback.model };
      }
      return target;
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const response = await Promise.race([
        input.client.session.messages({ path: { id: sessionID }, query: { limit: STEER_TARGET_MESSAGE_LIMIT } }),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error('session.messages timed out')), PARENT_LOOKUP_TIMEOUT_MS);
          timer.unref?.();
        }),
      ]);
      const found = steerTargetFromMessages((response as { data?: unknown } | undefined)?.data);
      const target: SteerTarget = { ...known };
      if (target.agent === undefined && found.agent !== undefined) {
        target.agent = found.agent;
      }
      if (target.model === undefined && found.model !== undefined) {
        target.model = found.model;
      }
      return target;
    } catch (error) {
      logger.warn(`steer agent/model lookup failed open for session ${sessionID}: ${errorText(error)}`);
      return known;
    } finally {
      if (timer !== undefined) {
        clearTimeout(timer);
      }
    }
  };
  const sessionLineage = async (sessionID: string): Promise<SessionContext[]> => {
    const lineage: SessionContext[] = [];
    const seen = new Set<string>();
    let current: string | null = sessionID;
    while (current !== null && !seen.has(current) && lineage.length <= MAX_PROFILE_ANCESTRY) {
      seen.add(current);
      const state = sessionState.get(current);
      lineage.push({ agent: state.agent, command: state.command });
      current = lineage.length <= MAX_PROFILE_ANCESTRY ? await resolveParent(current) : null;
    }
    return lineage;
  };
  // Tool-arg repair mode (static registration-time tier): 'full' keeps the
  // whole supervision pipeline; 'repair-only' disables the audit/guard/memo
  // features so the plugin only repairs malformed tool arguments. Same tier
  // order as resolveHookConfig (environment → project file → plugin options
  // → global file → default); no derived tier — mode is never derived.
  const mode: SupervisorMode =
    (guardsLocked && pickSupervisorMode(envText(ENV_MODE)) === 'repair-only'
      ? undefined
      : pickSupervisorMode(envText(ENV_MODE))) ??
    tiered(projectFile.config.mode, optionsConfig.mode, globalFile.config.mode) ??
    'full';
  const repairOnly = mode === 'repair-only';
  // FR-084/FR-089 (external-access design D10-D12): `request_access`
  // registers only when external access resolves enabled from the static
  // tiers at load, so a default install sees no sixth tool; the gate
  // itself resolves per call. Repair-only mode registers none of it.
  const externalAccessAtLoad =
    !repairOnly &&
    resolveHookConfig(undefined, { project: projectFile.config, global: globalFile.config, options: optionsConfig })
      .externalAccess.enabled;
  // FR-080 (design D1): relative paths resolve against the project
  // directory; a path under the directory or the worktree is internal.
  const pathContext = (): PathContext => ({
    base: input.directory,
    roots: [input.directory, input.worktree].filter(
      (root): root is string => typeof root === 'string' && path.isAbsolute(root) && root !== '/'
    ),
    home: homedir(),
  });
  // External-access design D6: session grants carry into descendant
  // sessions — the same parent lookup (and bound) as profile lineage.
  const sessionAncestors = async (sessionID: string): Promise<string[]> => {
    const ancestors: string[] = [];
    const seen = new Set<string>([sessionID]);
    let current = await resolveParent(sessionID);
    while (current !== null && !seen.has(current) && ancestors.length < MAX_PROFILE_ANCESTRY) {
      seen.add(current);
      ancestors.push(current);
      current = await resolveParent(current);
    }
    return ancestors;
  };
  // FR-058 derived tier: the OpenCode config's model (small_model
  // preferred) when no earlier tier set one. Lazy and memoized on
  // success only — a failed lookup (the server's HTTP listener may
  // not be up yet at plugin load) is retried on the next resolution.
  // Review round 2 (MEDIUM): the lookup is bounded by a timeout so a
  // hanging endpoint cannot stall every hook, and a persistently
  // failing endpoint is retried with a backoff instead of on every
  // hook — eventual consistency, bounded work.
  const DERIVED_LOOKUP_TIMEOUT_MS = 5000;
  const DERIVED_LOOKUP_FAILURE_BUDGET = 5;
  const DERIVED_LOOKUP_BACKOFF_MS = 60000;
  let derivedModel: string | undefined;
  let derivedModelResolved = false;
  let derivedLookupFailed = false;
  let derivedConsecutiveFailures = 0;
  let derivedNextAttemptAt = 0;
  const resolveDerivedModel = async (): Promise<string | undefined> => {
    if (derivedModelResolved) {
      return derivedModel;
    }
    if (derivedConsecutiveFailures >= DERIVED_LOOKUP_FAILURE_BUDGET && Date.now() < derivedNextAttemptAt) {
      derivedLookupFailed = true;
      return derivedModel;
    }
    // Review round 3 (LOW): the losing timeout timer is cleared on
    // every path, so a fast success does not leave it pending.
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const response = await Promise.race([
        input.client.config.get({ query: { directory: input.directory } }),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error('config.get timed out')), DERIVED_LOOKUP_TIMEOUT_MS);
          timer.unref?.();
        }),
      ]);
      // Review round 4 (LOW): an empty-string `small_model` is not
      // nullish, so a naive `??` would swallow the `model` fallback
      // and mark the lookup resolved with no model — treat blank
      // values as unset for both candidates.
      const smallModel = response.data?.small_model;
      const fullModel = response.data?.model;
      const model =
        typeof smallModel === 'string' && smallModel.trim() !== ''
          ? smallModel
          : typeof fullModel === 'string' && fullModel.trim() !== ''
            ? fullModel
            : undefined;
      if (model !== undefined) {
        derivedModel = model;
      }
      derivedModelResolved = true;
      derivedLookupFailed = false;
      derivedConsecutiveFailures = 0;
    } catch {
      // The listener may be down (bootstrap); retry on the next call —
      // but after a run of consecutive failures, back off first.
      derivedLookupFailed = true;
      derivedConsecutiveFailures += 1;
      if (derivedConsecutiveFailures >= DERIVED_LOOKUP_FAILURE_BUDGET) {
        derivedNextAttemptAt = Date.now() + DERIVED_LOOKUP_BACKOFF_MS;
      }
    } finally {
      if (timer !== undefined) {
        clearTimeout(timer);
      }
    }
    return derivedModel;
  };
  // Per-use config resolution (FR-056): every hook resolves the
  // effective config through this builder, applying the file/options
  // tiers and, when no earlier tier set a model, the derived tier.
  // Also carries the identity line (FR-055): logged once per process
  // on the FIRST hook-time resolution — by then the HTTP listener is
  // up, so the line reliably reaches the server log (a load-time
  // attempt could fire before the listener existed).
  const buildConfig = async (): Promise<HookConfig> => {
    const sources: SupervisorConfigSources = {
      project: projectFile.config,
      global: globalFile.config,
      options: optionsConfig,
      // Review round 2 (LOW): seeding the memoized derived model
      // keeps the steady state to a single resolution pass per hook.
      derivedModel: derivedModelResolved ? derivedModel : undefined,
    };
    let config = resolveHookConfig(undefined, sources);
    if (config.auditorModel === undefined && !derivedModelResolved) {
      const derived = await resolveDerivedModel();
      if (derived !== undefined) {
        config = resolveHookConfig(undefined, { ...sources, derivedModel: derived });
      }
    }
    // Deferred bootstrap warnings (review round 1, MEDIUM): flush on
    // the FIRST hook of THIS server instance — the identity-line
    // precedent (design D3), when the HTTP listener is reliably up.
    // Per-instance, because the identity line itself is
    // once-per-process: a second server() in the same process (tests
    // re-registering the plugin) still owns its own deferred
    // warnings, which must not be swallowed by an identity line
    // another instance already emitted.
    if (!bootstrapFlushed) {
      bootstrapFlushed = true;
      for (const warning of bootstrapWarnings.splice(0)) {
        logger.warn(warning);
      }
    }
    if (!logIdentityState.identityLogged) {
      logIdentityState.identityLogged = true;
      // Review round 1 (HIGH): the identity line also reports the
      // guard toggles and which bootstrap config tiers contributed
      // knobs — a flipped toggle or an applied file is otherwise
      // completely silent (only failures warn).
      const configTiers: string[] = [];
      if (Object.keys(projectFile.config).length > 0) {
        configTiers.push('project file');
      }
      if (Object.keys(globalFile.config).length > 0) {
        configTiers.push('global file');
      }
      if (Object.keys(optionsConfig).length > 0) {
        configTiers.push('plugin options');
      }
      logger.info(
        `v${PLUGIN_VERSION} loaded (mode: ${config.mode}, auditor: ${
          config.auditorModel ?? missingAuditorLabel(derivedLookupFailed)
        }, variant: ${config.auditorVariant ?? 'unset'}${
          directives.length > 0
            ? `, directives: ${directives.length} [${describeDirectiveSources(directives, parsedFiles.directives)}]`
            : ''
        }, guards: blockRewardHacking=${config.blockRewardHacking}, stepReference=${
          config.requireStepReferenceInTools
        }, lockGuards=${guardsLocked}${
          config.externalAccess.enabled
            ? `, externalAccess: ${config.externalAccess.readPolicy === 'gate' ? 'reads and writes gated' : 'writes gated'}`
            : ''
        }${
          profiles !== undefined && profiles.length > 0
            ? `, profiles: ${profiles.map((profile) => profile.name).join(', ')}`
            : ''
        }${configTiers.length > 0 ? `, config: ${configTiers.join(' + ')}` : ''})`
      );
      logIdentityState.identitySaidNoModel = config.auditorModel === undefined;
    }
    if (config.auditorModel === undefined) {
      // Review round 1 (MEDIUM): distinguish a failed host lookup
      // (retrying, the frozen 'none' was premature) from an
      // authoritative absence, so the log states which it is.
      logger.warn(missingAuditorWarning(derivedLookupFailed));
    } else if (logIdentityState.identitySaidNoModel) {
      // Review round 1 (MEDIUM): a late-resolving model (the FR-058
      // retry path) must not leave the frozen 'none' as the last
      // word — the enabling is announced.
      logIdentityState.identitySaidNoModel = false;
      logger.info(`auditor model resolved: ${config.auditorModel} — LLM peer audit enabled`);
    }
    return config;
  };
  // D2 adapter (task 3.2): the live audit path's invokeModel, bound
  // once per plugin load to this input's client and project directory
  // (the PluginInput identity the SDK client scopes its queries by).
  // Every audit drives a dedicated auditor side session scoped to the
  // same directory as the supervised conversation (FR-004); tests
  // substitute the client to exercise the path without a network.
  const invokeModel = createInvokeModel(input.client, input.directory, logger);
  // Task 3.3: the critique-delivery boundary, bound to the same client
  // so failed audits steer (or interrupt + steer) the supervised
  // session through the transports spike 1.2 confirmed. It enforces the
  // maxRegenerations bound, records every critique (FR-015), and never
  // rejects (FR-005).
  const deliverCritique = createCritiqueDelivery(input.client, logger, { resolveParent, resolveSteerTarget });

  // ── Tool-arg repair (arg-repair feature) ──────────────────────────

  // Directive `repair` rules extend the configured argRepair scope by
  // tool name or glob — the only way to cover MCP and plugin tools the
  // default builtin list cannot name.
  const repairToolMatchers = compileRepairTools(directives);

  /** Repair notices log once per key per session, so repeated skips do not spam the log. */
  const noticeOnce = (state: SessionState, key: string, message: string): void => {
    if (state.repairNotices.has(key)) {
      return;
    }
    state.repairNotices.add(key);
    logger.warn(message);
  };

  // Tool schemas are fetched once per provider/model and memoized — the
  // promise (including a null failure result) is cached, so a degraded
  // endpoint costs at most one lookup per key per process (the
  // derived-lookup precedent: eventual consistency, bounded work).
  const toolSchemaCache = new Map<string, Promise<ToolListEntry[] | null>>();
  const fetchToolSchemas = (providerID: string, modelID: string): Promise<ToolListEntry[] | null> => {
    const key = `${providerID}/${modelID}`;
    const cached = toolSchemaCache.get(key);
    if (cached !== undefined) {
      return cached;
    }
    const lookup = (async (): Promise<ToolListEntry[] | null> => {
      try {
        const response = await input.client.tool.list({
          query: { directory: input.directory, provider: providerID, model: modelID },
        });
        if (!Array.isArray(response.data)) {
          throw new Error(responseFailure('tool schema lookup failed', response));
        }
        return response.data;
      } catch (error) {
        logger.warn(`tool-arg repair: tool schemas unavailable for ${key}: ${errorText(error)}`);
        return null;
      }
    })();
    toolSchemaCache.set(key, lookup);
    return lookup;
  };

  const invokeRepairModel = createRepairInvoker(input.client, input.directory, logger);

  /**
   * Finds the message carrying the tool part for `callID`. The in-progress
   * assistant message is persisted before the tool executes, so the lookup
   * is safe from inside `tool.execute.before`.
   */
  const findToolMessage = async (sessionID: string, callID: string): Promise<SessionMessage | undefined> => {
    try {
      const response = await input.client.session.messages({ path: { id: sessionID } });
      const messages = response.data;
      if (!Array.isArray(messages)) {
        return undefined;
      }
      for (let index = messages.length - 1; index >= 0; index--) {
        const message = messages[index];
        if (message === undefined) {
          continue;
        }
        if (message.parts.some((part) => part?.type === 'tool' && part.callID === callID)) {
          return message;
        }
      }
      return undefined;
    } catch {
      return undefined;
    }
  };

  /** Reasoning/text evidence from the message that emitted the tool call. */
  const collectRepairEvidence = async (sessionID: string, callID: string): Promise<string> => {
    const message = await findToolMessage(sessionID, callID);
    if (message === undefined) {
      return '';
    }
    return message.parts
      .flatMap((part) =>
        (part?.type === 'reasoning' || part?.type === 'text') && typeof part.text === 'string' && part.text !== ''
          ? [part.text]
          : []
      )
      .join('\n\n');
  };

  /** Model-identity fallback when no `chat.message` payload captured it. */
  const fallbackModelIdentity = async (
    sessionID: string,
    callID: string
  ): Promise<{ providerID: string; modelID: string } | null> => {
    const message = await findToolMessage(sessionID, callID);
    if (message === undefined || message.info.role !== 'assistant') {
      return null;
    }
    const { providerID, modelID } = message.info;
    if (providerID === '' || modelID === '') {
      return null;
    }
    return { providerID, modelID };
  };

  /**
   * The `tool.execute.before` repair pass. Runs FIRST — before the guard —
   * so the guard sees repaired arguments, and never throws: every failure
   * path (including unrepairable args) fails open, leaving opencode's own
   * schema error to reach the model.
   */
  const runArgRepair = async (
    hookInput: { tool: string; sessionID: string; callID: string },
    output: { args: unknown },
    state: SessionState
  ): Promise<void> => {
    const config = await buildConfig();
    const argRepair = config.argRepair;
    if (!argRepair.enabled) {
      return;
    }
    const toolName = hookInput.tool;
    const inScope =
      argRepair.tools.includes('*') ||
      argRepair.tools.some((name) => name.toLowerCase() === toolName.toLowerCase()) ||
      matchRepairTools(repairToolMatchers, toolName);
    if (!inScope) {
      return;
    }
    // The plugin's own console tools never need repair.
    if (!repairOnly && hooks.tool !== undefined && Object.prototype.hasOwnProperty.call(hooks.tool, toolName)) {
      return;
    }
    // In-place mutation only works on plain-object args; primitives cannot
    // be repaired through the hook output.
    if (!isPlainObject(output.args)) {
      noticeOnce(
        state,
        `args-not-object:${toolName}`,
        `tool-arg repair: arguments for '${toolName}' are not an object; skipped`
      );
      return;
    }
    const identity = state.modelIdentity ?? (await fallbackModelIdentity(hookInput.sessionID, hookInput.callID));
    if (identity === null) {
      noticeOnce(
        state,
        `no-identity:${hookInput.sessionID}`,
        `tool-arg repair: no model identity for session '${hookInput.sessionID}'; skipped`
      );
      return;
    }
    const toolsList = await fetchToolSchemas(identity.providerID, identity.modelID);
    if (toolsList === null) {
      return; // fetchToolSchemas already logged the failure.
    }
    const toolDef = toolsList.find((entry) => entry.id === toolName);
    if (toolDef === undefined) {
      noticeOnce(
        state,
        `no-schema:${toolName}`,
        `tool-arg repair: no schema advertised for tool '${toolName}'; skipped`
      );
      return;
    }
    let invoker: RepairInvoker | null = null;
    if (argRepair.model !== undefined) {
      if (state.repairAttempts >= argRepair.maxPerSession) {
        noticeOnce(
          state,
          'repair-bound',
          `tool-arg repair: per-session bound of ${argRepair.maxPerSession} reached; malformed arguments now fail normally`
        );
      } else {
        const model = argRepair.model;
        invoker = (prompt: string): Promise<string> => {
          state.repairAttempts += 1;
          return invokeRepairModel(prompt, model, argRepair.timeoutMs);
        };
      }
    }
    const outcome = await repairToolArgs(output.args, toolDef.parameters, invoker, {
      tool: toolName,
      getEvidence: () => collectRepairEvidence(hookInput.sessionID, hookInput.callID),
    });
    if (outcome.status === 'repaired' && outcome.args !== undefined) {
      const applied = mergeArgsInPlace(output.args, outcome.args);
      if (!applied) {
        logger.warn(`tool-arg repair: repaired arguments for '${toolName}' could not be applied in place`);
        return;
      }
      logger.info(`repaired tool '${toolName}' arguments via ${outcome.method}`);
      if (!repairOnly) {
        appendBounded(
          state.solvedItems,
          { tool: toolName, outcome: `arguments repaired (${outcome.method})` },
          SOLVED_RETENTION_CAP
        );
      }
      return;
    }
    if (outcome.status === 'unrepairable') {
      logger.warn(`tool '${toolName}' arguments unrepairable: ${outcome.reason}`);
      return;
    }
    if (outcome.status === 'error') {
      logger.warn(`tool-arg repair failed open for '${toolName}': ${outcome.reason}`);
    }
  };

  /**
   * Waits for the session's in-flight audit continuations, bounded by
   * `traceAwaitState.timeoutMs` (FR-067, design D8). A rejected
   * continuation counts as settled: `allSettled` never rethrows into
   * the hook, each observed rejection is logged once, and the caller
   * re-checks the live trace. The timer is cleared on every path (the
   * round-3 derived-lookup precedent). Returns 'settled' or 'timeout'.
   */
  const waitForPendingAudits = async (
    pending: Map<Promise<unknown>, string[]>
  ): Promise<'settled' | 'timeout'> => {
    const pendingList = [...pending.keys()];
    const settled = Promise.allSettled(pendingList);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<'timeout'>((resolve) => {
      timer = setTimeout(() => resolve('timeout'), traceAwaitState.timeoutMs);
    });
    try {
      const winner = await Promise.race([settled.then(() => 'settled' as const), timeout]);
      if (winner === 'settled') {
        const results = await settled;
        for (const result of results) {
          if (result.status === 'rejected') {
            logger.warn(`in-flight audit continuation rejected while a tool call waited: ${errorText(result.reason)}`);
          }
        }
      }
      return winner;
    } finally {
      clearTimeout(timer);
    }
  };

  /**
   * Question-flow minting (FR-085, external-access design D7): matches a
   * completed `question` call against the session's pending requests and
   * mints a once or session grant from the engineer's answer, using the
   * stored request's path and mode. An edited question or an
   * undecidable answer mints nothing; a decision removes the request.
   * One `[supervisor]` line per outcome is appended to the tool output.
   */
  const mintAccessGrants = (args: unknown, output: unknown, state: SessionState): void => {
    const notes: string[] = [];
    for (const { request, reply, edited } of matchQuestionReplies(args, output, state.pendingAccessRequests)) {
      if (edited) {
        logger.warn(`external-access request ${request.id}: the relayed question was edited; no grant minted`);
        notes.push(
          `[supervisor] access request ${request.id}: the question differs from the one request_access returned, so no grant was minted. Relay it unchanged.`
        );
        continue;
      }
      if (reply === null) {
        notes.push(`[supervisor] access request ${request.id}: no decision in the answer; the request stays pending.`);
        continue;
      }
      state.pendingAccessRequests = state.pendingAccessRequests.filter((pending) => pending !== request);
      if (reply === 'deny') {
        logger.info(`external-access request ${request.id} denied by the engineer: ${request.mode} ${request.path}`);
        notes.push(`[supervisor] access request ${request.id} denied: no grant for ${request.path}.`);
        continue;
      }
      const lifetime = reply === 'once' ? 'once' : 'session';
      state.externalGrants = appendRecent(
        state.externalGrants,
        { path: request.path, mode: request.mode, lifetime, requestId: request.id },
        MAX_SESSION_GRANTS
      );
      logger.info(
        `external-access grant minted from request ${request.id}: ${request.mode} ${request.path} (${lifetime})${
          reply === 'persistent'
            ? `; for a grant across sessions add ${grantFileRecord(request.path, request.mode)} to ${EXTERNAL_GRANTS_FILE}`
            : ''
        }`
      );
      notes.push(
        `[supervisor] access request ${request.id} granted: ${request.mode} ${request.path} (${lifetime === 'once' ? 'one call' : 'this session'}). Retry the blocked call.`
      );
    }
    const record = output as { output?: unknown } | null;
    if (notes.length > 0 && record !== null && typeof record === 'object' && typeof record.output === 'string') {
      record.output = `${record.output}\n${notes.join('\n')}`;
    }
  };

  /**
   * Text tool-call recovery (FR-090..FR-095, design D2-D4): on idle,
   * reads the session's last message; when it is an assistant turn
   * whose last text writes a call to a registered tool and no tool
   * part follows, steers the session through `promptAsync` to make the
   * real call. Bounded in a row by `textToolCall.maxPerSession`;
   * deduped per message; never throws (FR-095).
   */
  const recoverTextToolCall = async (sessionID: string, state: SessionState): Promise<void> => {
    if (state.textToolCallInFlight) {
      return;
    }
    state.textToolCallInFlight = true;
    try {
      const config = await buildConfig();
      if (!config.textToolCall.enabled) {
        return;
      }
      // Bounded fetch (FR-095, review round 1): the check reads only the
      // last message, and the server pages newest-first then reverses to
      // chronological order, so limit 1 returns exactly that message —
      // no O(transcript) transfer on every idle turn. On v2 the facade
      // still fetches the full context (v2 has no bounded read) but
      // translates only the window; see the V1ClientFacade notes.
      const response = await input.client.session.messages({ path: { id: sessionID }, query: { limit: 1 } });
      const messages = response.data;
      if (!Array.isArray(messages)) {
        return;
      }
      const last = messages[messages.length - 1];
      if (last === undefined || last.info.role !== 'assistant') {
        return;
      }
      const messageID = last.info.id;
      if (messageID !== undefined && messageID === state.textToolCallChecked) {
        return; // FR-093: the turn's second idle notification
      }
      const identity =
        state.modelIdentity ??
        (last.info.providerID !== '' && last.info.modelID !== ''
          ? { providerID: last.info.providerID, modelID: last.info.modelID }
          : undefined);
      if (identity === undefined) {
        return;
      }
      const toolsList = await fetchToolSchemas(identity.providerID, identity.modelID);
      if (toolsList === null) {
        return; // fail open (FR-095); fetchToolSchemas logged it
      }
      const toolIds = new Set<string>(toolsList.map((entry) => entry.id));
      for (const name of Object.keys(hooks.tool ?? {})) {
        toolIds.add(name);
      }
      const assessment = assessLastTurn(messages as unknown as TurnMessage[], toolIds);
      state.textToolCallChecked = messageID;
      if (assessment === null) {
        return;
      }
      if (assessment.detection === null) {
        state.textToolCallStreak = 0;
        return;
      }
      const call = assessment.detection;
      logger.warn(`text tool call detected in session ${sessionID}: '${call.tool}' written as ${call.shape} text`);
      // Design D7 / FR-093: a subagent's parent already holds its final
      // text as the task result, so a steer here would run a turn nobody
      // reads; the parent's task boundary corrects it (FR-096).
      if ((await resolveParent(sessionID)) !== null) {
        logger.info(`session ${sessionID} is a subagent session; correction is handled at its parent's task call`);
        return;
      }
      const bound = config.textToolCall.maxPerSession;
      if (state.textToolCallStreak >= bound) {
        logger.warn(
          `text tool-call correction bound (${bound}) reached for session ${sessionID}; the session stays idle`
        );
        return;
      }
      // Reserve the slot before the await (design D4); released when
      // delivery fails, so only delivered corrections count (FR-095).
      state.textToolCallStreak += 1;
      try {
        // FR-112: the correction runs under the session's own agent and model.
        // The turn's own assistant message stands in when chat.message
        // recorded nothing, keeping the idle check to one bounded fetch.
        const lastInfo = last.info as { agent?: unknown; mode?: unknown };
        const turnAgent =
          typeof lastInfo.agent === 'string' && lastInfo.agent !== ''
            ? lastInfo.agent
            : typeof lastInfo.mode === 'string' && lastInfo.mode !== ''
              ? lastInfo.mode
              : undefined;
        const target = await resolveSteerTarget(sessionID, state, {
          ...(turnAgent !== undefined ? { agent: turnAgent } : {}),
          model: identity,
        });
        const delivered = await input.client.session.promptAsync({
          path: { id: sessionID },
          body: { ...target, parts: [{ type: 'text', text: textToolCallMessage(call), synthetic: true }] },
        });
        if (delivered.error !== undefined && delivered.error !== null) {
          throw new Error(responseFailure('text tool-call correction failed', delivered));
        }
        logger.info(
          `text tool-call correction ${state.textToolCallStreak}/${bound} sent to session ${sessionID}: make the '${call.tool}' call`
        );
      } catch (error) {
        // A human message may have reset the run to 0 while the delivery
        // was in flight; never let a failed release push it below zero
        // (review round 1), or the session would win one extra correction.
        state.textToolCallStreak = Math.max(0, state.textToolCallStreak - 1);
        logger.error(`text tool-call correction failed open: ${errorText(error)}`);
      }
    } catch (error) {
      logger.error(`text tool-call check failed open: ${errorText(error)}`);
    } finally {
      state.textToolCallInFlight = false;
    }
  };

  /**
   * Subagent text tool-call recovery (FR-096..FR-098, subagent design
   * D1-D5): runs in the parent's `tool.execute.after` for a completed
   * foreground `task` call, after the subagent's turn ends and before
   * OpenCode hands the (mutable) output to the parent. A subagent whose
   * last turn wrote a tool call as text is prompted synchronously with
   * the correction under its own agent and model, bounded in a row by
   * `textToolCall.maxPerSession`; the parent's result then carries the
   * corrected final text, or a note when the call still never ran.
   * Never throws; before a detection the output is left untouched.
   */
  const recoverSubagentTask = async (output: unknown): Promise<void> => {
    const record = output as { output?: unknown; metadata?: unknown } | null;
    if (record === null || typeof record !== 'object' || typeof record.output !== 'string') {
      return;
    }
    const metadata = (
      record.metadata !== null && typeof record.metadata === 'object' ? record.metadata : {}
    ) as { sessionId?: unknown; background?: unknown };
    const childID = metadata.sessionId;
    if (metadata.background === true || typeof childID !== 'string' || childID === '' || isAuditorSessionId(childID)) {
      return; // FR-098: background runs inject their result later
    }
    const originalBody = parseTaskResult(record.output);
    if (originalBody === null) {
      return; // FR-098: not a completed task result
    }
    let pending: TextToolCall | null = null;
    let corrected: string | null = null;
    try {
      const config = await buildConfig();
      if (!config.textToolCall.enabled) {
        return;
      }
      const response = await input.client.session.messages({ path: { id: childID }, query: { limit: 1 } });
      const messages = response.data;
      let last: TurnMessage | undefined = Array.isArray(messages)
        ? (messages[messages.length - 1] as unknown as TurnMessage | undefined)
        : undefined;
      const info = (last?.info ?? {}) as {
        role?: unknown;
        providerID?: unknown;
        modelID?: unknown;
        agent?: unknown;
        mode?: unknown;
      };
      if (last === undefined || info.role !== 'assistant') {
        return;
      }
      if (typeof info.providerID !== 'string' || info.providerID === '' || typeof info.modelID !== 'string' || info.modelID === '') {
        return;
      }
      const model = { providerID: info.providerID, modelID: info.modelID };
      // Design D2: without the subagent's agent OpenCode would answer
      // the correction with the default agent.
      const agent =
        typeof info.agent === 'string' && info.agent !== ''
          ? info.agent
          : typeof info.mode === 'string' && info.mode !== ''
            ? info.mode
            : undefined;
      const toolsList = await fetchToolSchemas(model.providerID, model.modelID);
      if (toolsList === null) {
        return; // fail open (FR-098); fetchToolSchemas logged it
      }
      const toolIds = new Set<string>(toolsList.map((entry) => entry.id));
      for (const name of Object.keys(hooks.tool ?? {})) {
        toolIds.add(name);
      }
      const state = sessionState.get(childID);
      const bound = config.textToolCall.maxPerSession;
      for (;;) {
        const assessment = assessLastTurn([last], toolIds);
        if (assessment === null) {
          break; // an errored or text-less turn: keep what we have
        }
        if (assessment.detection === null) {
          state.textToolCallStreak = 0;
          pending = null;
          break;
        }
        pending = assessment.detection;
        logger.warn(
          `text tool call detected in subagent session ${childID}: '${pending.tool}' written as ${pending.shape} text`
        );
        if (state.textToolCallStreak >= bound) {
          logger.warn(
            `text tool-call correction bound (${bound}) reached for subagent session ${childID}; the parent gets a note`
          );
          break;
        }
        state.textToolCallStreak += 1;
        let reply: { data?: unknown; error?: unknown };
        try {
          reply = await input.client.session.prompt({
            path: { id: childID },
            body: {
              ...(agent !== undefined ? { agent } : {}),
              model,
              parts: [{ type: 'text', text: textToolCallMessage(pending), synthetic: true }],
            },
          });
          if (reply.error !== undefined && reply.error !== null) {
            throw new Error(responseFailure('subagent text tool-call correction failed', reply));
          }
        } catch (error) {
          state.textToolCallStreak = Math.max(0, state.textToolCallStreak - 1);
          logger.error(`subagent text tool-call correction failed open: ${errorText(error)}`);
          break;
        }
        const next = reply.data as TurnMessage | undefined;
        if (next === undefined || next === null || typeof next !== 'object') {
          break;
        }
        last = next;
        corrected = lastTextOf(next.parts);
        logger.info(
          `text tool-call correction ${state.textToolCallStreak}/${bound} completed in subagent session ${childID}: '${pending.tool}'`
        );
      }
    } catch (error) {
      logger.error(`subagent text tool-call check failed open: ${errorText(error)}`);
    }
    let body = corrected ?? originalBody;
    if (pending !== null) {
      body = `${body}\n\n${subagentTextToolCallNote(pending)}`;
    }
    if (body !== originalBody) {
      record.output = replaceTaskResult(record.output, body) ?? record.output;
    }
  };

  const hooks: Hooks = {
    /**
     * Reasoning observation (design D1; spike 1.1, tasks 3.2–3.3).
     * Fire-and-forget: the runtime never awaits a rejection here, so
     * the body catches everything and the returned promise never
     * rejects. Dedupe runs synchronously before any async work
     * (FR-001); the audit then strips narrative (FR-002), runs the
     * deterministic invariants and the side-session peer audit, records
     * passed steps in the verified trace (FR-006), and hands failed
     * audits to the critique-delivery boundary (FR-007/FR-008): steer
     * for minor, interrupt + steer for severe, bounded and recorded.
     */
    event: async ({ event }) => {
      try {
        // FR-072 (design D1/D4): record each session's parent so guard
        // profiles reach the subagent sessions a task starts.
        if (event.type === 'session.created' || event.type === 'session.updated') {
          const info = event.properties.info;
          // FR-099: a side session made by ANY copy of the plugin (any
          // version) is suppressed from its first event on — the title
          // is the one marker every copy can see.
          if (typeof info?.id === 'string' && isSideSessionTitle(info.title)) {
            auditorSessionIds.add(info.id);
            return;
          }
          if (typeof info?.id === 'string' && !isAuditorSessionId(info.id)) {
            sessionState.get(info.id).parentID =
              typeof info.parentID === 'string' && info.parentID !== '' ? info.parentID : null;
          }
          return;
        }
        // FR-099: a deleted session emits no further events.
        if (event.type === 'session.deleted') {
          const info = event.properties.info;
          if (typeof info?.id === 'string') {
            auditorSessionIds.delete(info.id);
          }
          return;
        }
        // FR-072: an idle session has finished the command's task; the
        // next human-typed message starts a new one (see chat.message).
        const idleSessionID =
          event.type === 'session.idle'
            ? event.properties.sessionID
            : event.type === 'session.status' && event.properties.status?.type === 'idle'
              ? event.properties.sessionID
              : undefined;
        if (idleSessionID !== undefined) {
          if (typeof idleSessionID === 'string' && !isAuditorSessionId(idleSessionID)) {
            const idle = sessionState.get(idleSessionID);
            if (idle.command !== undefined) {
              idle.commandEnded = true;
            }
            // FR-090..FR-095: a turn that ended with a tool call
            // written as text gets a bounded correction.
            await recoverTextToolCall(idleSessionID, idle);
          }
          return;
        }
        // Switch on event.type: undeclared types (message.part.delta
        // and friends) arrive at runtime and are not errors (spike 1.1).
        if (event.type !== 'message.part.updated') {
          return;
        }
        const part = event.properties.part;
        // Self-suppression FIRST (review iteration 2, HIGH): the
        // plugin's own side sessions share this directory, so their
        // bus events reach this hook — without this check the
        // auditor's reasoning parts would be audited recursively,
        // recorded as state, and steerable. See `auditorSessionIds`.
        if (isAuditorSessionId(part.sessionID)) {
          return;
        }
        // Completed reasoning parts only: the terminal publication
        // carries the full text once time.end is set (spike 1.1).
        if (part.type !== 'reasoning' || part.time.end === undefined) {
          return;
        }
        const state = sessionState.get(part.sessionID);
        const partKey = `${part.sessionID}:${part.messageID}:${part.id}`;
        if (state.seenParts.has(partKey)) {
          return; // FR-001: duplicate audits are structurally impossible.
        }
        state.seenParts.add(partKey);
        // Task 3.2 — the live audit path. FR-002: strip narrative per
        // config.stripMode BEFORE the invariant checks, the audit, and
        // trace matching; each completed part contributes one step.
        // FR-070 (design D3): the entry carries the stripped step's
        // path tokens in a box the continuation fills once the strip
        // resolves — registration stays synchronous with the dispatch
        // (FR-067's wait contract), and a waiter reading before the
        // strip completes sees no coverage (fail-closed). The
        // continuation (config → strip → audit → trace mutation /
        // critique delivery) still resolves only after the trace
        // mutation, and the finally deregistration keeps the map
        // from leaking.
        const stepTokens: string[] = [];
        const continuation = (async () => {
          const config = await buildConfig();
          const [stepText] = stripNarrative([part.text], config.stripMode);
          // A bounded loop, never spread-into-push: an adversarial
          // step could otherwise exceed the argument-count limit
          // (review iteration 2).
          for (const token of stepText ? extractPathTokens(stepText) : []) {
            stepTokens.push(token);
          }
          // Nothing formal survives stripping: no audit, no model call,
          // nothing recorded (runPeerAudit would no-op; skip even that).
          if (stepText === undefined || stepText === '') {
            return;
          }
          // Deterministic invariants (FR-003) short-circuit inside
          // runPeerAudit before the side-session call; the goal (FR-013,
          // captured by `chat.message`) scopes drift findings whenever
          // present, and the engineer directives (FR-031) add violation
          // criteria whenever configured.
          // FR-114: the calls that completed before this part, kept as
          // a snapshot so a re-check can tell which calls came later.
          const before = [...state.solvedItems];
          const injectedText = renderInjectedArgs(injectedArgsForSession(part.sessionID));
          let outcome = await runPeerAudit(
            [stepText],
            config,
            invokeModel,
            state.goal,
            directivesAdvisory ?? undefined,
            // FR-106: args other plugins injected on this session's calls.
            injectedText,
            // FR-115: the calls that completed before this part.
            auditProgress(before),
            undefined,
            // FR-116: what the engineer typed after the goal.
            renderLaterUserMessages(state.laterUserMessages)
          );
          // FR-114 (issue #91): a peer finding about a step the session
          // has since moved past is checked once more with the calls that
          // completed while the audit ran — usually the calls the step
          // planned, whose results settle what the step claimed. A
          // re-check that passes drops the finding; one that fails
          // replaces it with the fresher critique; one that fails open
          // keeps the original finding. Severe findings are never
          // re-checked: their interrupt must not wait on a second model
          // call while the agent keeps working, and a later call that
          // "worked" cannot excuse a severe violation.
          if (!outcome.passed && outcome.source === 'peer' && outcome.severity !== 'severe') {
            const later = solvedItemsAfter(state.solvedItems, before[before.length - 1]);
            if (later.length > 0) {
              const recheck = await runPeerAudit(
                [stepText],
                config,
                invokeModel,
                state.goal,
                directivesAdvisory ?? undefined,
                injectedText,
                auditProgress(before),
                renderSessionProgress(later, AUDIT_PROGRESS_CAP, false, AUDIT_DETAIL_COUNT),
                renderLaterUserMessages(state.laterUserMessages)
              );
              if (recheck.error === undefined && (recheck.passed || recheck.source === 'peer')) {
                logger.info(
                  recheck.passed
                    ? `audit finding dropped: the re-check with ${later.length} later call(s) passed`
                    : `audit finding re-checked with ${later.length} later call(s) and still failed`
                );
                outcome = recheck;
              }
            }
          }
          // FR-006/FR-063: the step joins the verified trace whenever the
          // outcome records — passed steps and minor deterministic-invariant
          // failures alike (the latter marked `passed: false`, since the
          // trace is a path ledger and a misstated tally does not revoke the
          // part's file reasoning). Severe findings and peer failures evict
          // (`outcomeRecordsStep`); fail-open outcomes pass (FR-005), so a
          // degraded auditor never fences the session's tools.
          if (outcomeRecordsStep(outcome)) {
            state.verifiedSteps.push(traceEntry(stepText, outcome));
            if (outcome.error !== undefined) {
              logger.warn(`peer audit failed open; step recorded as passed: ${outcome.error}`);
            }
          }
          if (!outcome.passed) {
            // Task 3.3 — critique delivery (FR-007/FR-008; spike 1.2). A
            // minor invariants failure that stayed in the trace still gets
            // its steering critique. An absent severity defaults to minor
            // (design D3, fail-open conservatism: the bounded steer, never
            // the interrupt).
            await deliverCritique({
              sessionID: part.sessionID,
              critique: outcome.critique,
              severity: outcome.severity ?? 'minor',
              config,
              state,
            });
          }
        })();
        // FR-070 (design D3): the entry carries the stripped step's
        // path tokens — the shared grammar, so "the step names the
        // path" and "the guard demands the path" agree by construction.
        state.pendingAudits.set(continuation, stepTokens);
        try {
          // Fire-and-forget contract (spike 1.3) preserved: the outer
          // catch observes any rejection; a waiting tool call observes
          // it through `waitForPendingAudits` (logged once there).
          await continuation;
        } finally {
          state.pendingAudits.delete(continuation);
        }
      } catch (error) {
        logger.error(`event hook failed: ${errorText(error)}`);
      }
    },

    /**
     * Goal capture (design D1; task 3.4): the FIRST user message of
     * the session becomes the goal (FR-013) — the audit's scope-drift
     * reference and the memo's "Session goal" line (FR-016). Never
     * replaced once set. Only user-role messages qualify (checked at
     * runtime — the typings type the payload as UserMessage, but a
     * host oddity could carry another role), and only their
     * non-synthetic text parts count: synthetic parts are plugin/host
     * injections, not user input. Whitespace-only text is no goal.
     * Fail-open (FR-005): odd payloads are logged, never thrown.
     */
    'chat.message': async (hookInput, output) => {
      try {
        // Self-suppression first (see `auditorSessionIds`): the audit
        // prompt must never become a side session's goal.
        if (isAuditorSessionId(hookInput.sessionID)) {
          return;
        }
        if (output?.message?.role !== 'user') {
          return; // not a user message (or an odd payload) — no goal
        }
        const state = sessionState.get(hookInput.sessionID);
        // FR-072 (design D1): the latest user message's agent is matched
        // by global profiles; recorded in every mode.
        if (typeof hookInput.agent === 'string' && hookInput.agent !== '') {
          state.agent = hookInput.agent;
        }
        // FR-072: a command scopes one task. After the session went idle,
        // a human-typed message (non-synthetic text) that is not itself a
        // slash command — `command.execute.before` resets `commandEnded`
        // first — starts a new task, so the command no longer applies.
        // Messages during the task (plugin summaries, steers) keep it.
        if (state.commandEnded && userMessageText(output?.parts) !== '') {
          state.command = undefined;
          state.commandEnded = false;
        }
        // FR-092: a human-typed message starts a fresh run of text
        // tool-call corrections; the plugin's synthetic steer does not.
        if (userMessageText(output?.parts) !== '') {
          state.textToolCallStreak = 0;
        }
        // Tool-arg repair: capture the session's model identity in every
        // mode — it drives the per-model tool-schema lookup.
        const model = hookInput.model;
        if (
          model !== undefined &&
          typeof model.providerID === 'string' &&
          model.providerID !== '' &&
          typeof model.modelID === 'string' &&
          model.modelID !== ''
        ) {
          state.modelIdentity = { providerID: model.providerID, modelID: model.modelID };
        }
        if (repairOnly) {
          return; // goal capture is audit-pipeline state; repair-only skips it
        }
        const text = userMessageText(output?.parts);
        if (text === '') {
          return; // whitespace-only or absent text is no goal
        }
        if (state.goal !== undefined) {
          // FR-013: the first user message stays the goal. FR-116: later
          // human-typed messages amend it, so audits list them; the
          // plugin's synthetic steers never count (no user text).
          state.laterUserMessages.push(text);
          if (state.laterUserMessages.length > AUDIT_USER_MESSAGES_CAP) {
            state.laterUserMessages.splice(0, state.laterUserMessages.length - AUDIT_USER_MESSAGES_CAP);
          }
          return;
        }
        state.goal = text;
      } catch (error) {
        logger.error(`chat.message hook failed open: ${errorText(error)}`);
      }
    },

    /**
     * Tool guard (design D1; task 3.5; spike 1.3): verifies every
     * tool call's intent (FR-009..FR-012) before execution against
     * the session's live verified trace — the same stripped,
     * audit-passed steps the `event` hook records (FR-006); the trace
     * and the guard config resolve per call. Throwing is the
     * sanctioned block (spike 1.3): the rejection preserves the
     * message, which becomes the tool-error result the model sees and
     * can self-correct from (FR-012). Guard infrastructure itself
     * fails open (FR-005) — only the deliberate block throw ever
     * rejects.
     */
    'tool.execute.before': async (hookInput, output) => {
      let verification: ToolVerificationResult;
      // FR-086 (external-access design D8): once grants this call would
      // use, spent only if the whole guard lets the call proceed.
      let spendOnceGrants: (() => void) | undefined;
      try {
        // Self-suppression first (see `auditorSessionIds`): the
        // plugin's own side sessions are not supervised conversations
        // to fence.
        if (isAuditorSessionId(hookInput.sessionID)) {
          return;
        }
        // The session's live verified trace (FR-006): the same array
        // the event hook pushes stripped, passed steps onto, so the
        // guard sees every step as soon as its audit completes.
        // FR-029: trigger rules are evaluated on every call — a
        // blocked call still records its trigger, because the
        // attempt itself is signal; recording happens before the
        // guard decision so neither path loses it.
        const state = sessionState.get(hookInput.sessionID);
        // Tool-arg repair runs FIRST (arg-repair feature): malformed
        // arguments are repaired in place before the guard so the guard —
        // and the tool itself — see the repaired values. Fail-open: a
        // repair crash never blocks the call.
        try {
          await runArgRepair(hookInput, output, state);
        } catch (error) {
          logger.warn(`tool-arg repair failed open: ${errorText(error)}`);
        }
        if (repairOnly) {
          return;
        }
        const argPaths = extractPolicyPaths(output.args);
        // FR-079: triggers also see nested argument paths.
        for (const id of matchTriggers(compiledTriggers, hookInput.tool, extractDirectivePaths(output.args))) {
          if (!state.triggeredDirectives.includes(id)) {
            state.triggeredDirectives.push(id);
            // Design III observability (review round 1): triggers are
            // logged like blocks — the engineer sees when policy
            // surfaced without watching the memo.
            logger.info(`directive '${id}' triggered by tool '${hookInput.tool}'`);
          }
        }
        // FR-067 (design D8): config and the console-tool set resolve
        // once per call; `runGuard` re-runs the pure check against the
        // live trace after a settled wait without re-resolving config.
        const guardConfig = await buildConfig();
        const consoleTools = new Set(hooks.tool !== undefined ? Object.keys(hooks.tool) : []);
        // FR-074 (design D3/D4): a global profile matching this session
        // or an ancestor may exempt this tool from the trace check only.
        // Lineage resolves only when some profile could exempt this tool,
        // so other calls never pay for parent lookups.
        const exemption =
          toolMayBeExempt(hookInput.tool, profiles)
            ? traceExemption(await sessionLineage(hookInput.sessionID), hookInput.tool, profiles)
            : null;
        const exemptReason = exemption?.reason ?? null;
        const runGuard = () =>
          verifyToolIntent(
            { name: hookInput.tool, arguments: output.args },
            // FR-010 path ledger: the guard matches against recorded step
            // text. Entries map to text here — a minor-failed entry keeps
            // its file reasoning visible to the guard (FR-063) — keeping
            // verifyToolIntent's pure-module signature on plain strings.
            state.verifiedSteps.map((entry) => entry.text),
            guardConfig,
            enforcement,
            // FR-065 (design D7): the plugin's own console tools skip the
            // file-path trace check. Derived from the registered tool map —
            // the same source the gate exemption below uses — so a future
            // console tool is exempt automatically; the reward-hacking
            // check inside the guard still applies to them.
            consoleTools,
            exemptReason
          );
        // Review iteration 4 (FR-012): a budget-exhausted block is a
        // distinct diagnosis — the matcher stopped early — so the
        // engineer sees it in the log, not just the model in the reason.
        const warnBudgetExhausted = (): void => {
          if (!verification.allowed && verification.budgetExhausted === true) {
            logger.warn(
              `trace-check glob work budget exhausted; the scan stopped early and failed closed: tool '${hookInput.tool}'${verification.unmatchedToken !== undefined ? `, token '${verification.unmatchedToken}'` : ''}`
            );
          }
        };
        verification = runGuard();
        warnBudgetExhausted();
        // FR-074 (design D7): an applied exemption is observable per call —
        // logged once per profile+tool pair per session (the FR-046
        // first-grant precedent), so an engineer reviewing logs can
        // distinguish a skipped trace check from one that passed on merits.
        if (exemption !== null && verification.allowed && verification.reason === exemption.reason) {
          const noticeKey = `${exemption.profile}:${hookInput.tool}`;
          if (!state.traceExemptionNotices.has(noticeKey)) {
            state.traceExemptionNotices.add(noticeKey);
            logger.info(exemption.reason);
          }
        }
        // FR-067 (design D8) + FR-070 (design D4/D5): await-on-miss.
        // A trace block with an in-flight audit continuation means the
        // reasoning that would reference these paths may not have
        // settled when the call arrived (same-turn interleave). One
        // bounded wait per call (`traceAwaitState.timeoutMs`); a
        // settled wait re-runs the guard against the settled trace,
        // and a rejected continuation still counts as settled.
        // Reward-hacking and directive blocks never charge the wait
        // (their causes are not trace races), and the empty-trace
        // allow (FR-011) never waits. A timed-out wait fails open —
        // the live agent's progress outranks one unverified call —
        // bounded per session by `maxTimeoutFailOpens`; past the cap
        // it blocks, naming the still-unsettled audit so the model
        // can wait and retry. When the blocked token is provably
        // named by an in-flight audit's step text (a covered wait),
        // the timeout charges `maxCoveredTimeoutFailOpens` instead —
        // the correction is in flight, so the retry loop ends rather
        // than hard-blocking (FR-070, design D4).
        if (
          !verification.allowed &&
          verification.blockedCheck === 'trace' &&
          state.pendingAudits.size > 0
        ) {
          // FR-070 (design D5): snapshot before the wait so a settled
          // wait can distinguish an evicted correction from absent
          // reasoning.
          const before = new Map(state.pendingAudits);
          const unmatched = verification.unmatchedToken;
          const wait = await waitForPendingAudits(state.pendingAudits);
          if (wait === 'settled') {
            verification = runGuard();
            warnBudgetExhausted();
            // FR-070 (design D5): the correction was reasoned and
            // audited but did not record — say so instead of blaming
            // absent reasoning. Attribution follows the re-run
            // verdict's own token (review iteration 2): it names
            // what is blocked NOW, where the pre-wait token names
            // what was blocked before the wait.
            const freshUnmatched = verification.unmatchedToken ?? unmatched;
            if (
              !verification.allowed &&
              verification.blockedCheck === 'trace' &&
              freshUnmatched !== undefined
            ) {
              // One budget for the whole eviction check (review
              // iteration 4): a fresh budget per box would multiply
              // the bound by pendingAudits.size.
              const evictionBudget = createGlobBudget();
              const evicted = [...before.keys()]
                .filter((promise) => !state.pendingAudits.has(promise))
                .some((promise) => isTokenCovered(freshUnmatched, before.get(promise) ?? [], evictionBudget));
              if (evicted) {
                verification = {
                  allowed: false,
                  reason: `Tool '${hookInput.tool}' blocked by the file-path trace check: recent reasoning named '${freshUnmatched}' but its audit did not pass, so it is not in the verified trace. Restate the step factually so it survives audit, then retry once that audit settles.`,
                  blockedCheck: 'trace',
                  unmatchedToken: freshUnmatched
                };
              }
            }
          } else {
            // FR-070 (design D4): coverage is decided at timeout — by
            // then the strip has long filled the step-token box, and a
            // wait whose blocked token an in-flight audit provably
            // names charges its own bounded budget instead of the
            // uncovered one. Coverage reads the PRE-WAIT snapshot
            // deliberately (design D4, review iteration 2): an audit
            // in flight when the wait began confers covered relief
            // for this wait even if it settles before the timeout —
            // the correction was reasoned before the call blocked,
            // which is what relief is for.
            // One budget for the whole coverage check (review
            // iteration 4): the loop over in-flight audit boxes must
            // share a single aggregate — the isTokenCovered idiom.
            const coverageBudget = createGlobBudget();
            const covered =
              unmatched !== undefined &&
              [...before.values()].some((tokens) => isTokenCovered(unmatched, tokens, coverageBudget));
            if (covered) {
              state.coveredTimeoutFailOpens += 1;
              if (state.coveredTimeoutFailOpens > guardConfig.maxCoveredTimeoutFailOpens) {
                verification = {
                  allowed: false,
                  reason: `Tool '${hookInput.tool}' blocked by the file-path trace check: an earlier reasoning audit is still unsettled after ${traceAwaitState.timeoutMs} ms and the session's covered timeout fail-open cap (${guardConfig.maxCoveredTimeoutFailOpens}) is reached. Wait for the audit to settle, then retry.`,
                  blockedCheck: 'trace',
                  unmatchedToken: unmatched
                };
              } else {
                logger.warn(
                  `trace-check wait timed out on a covered token; failing open (${state.coveredTimeoutFailOpens}/${guardConfig.maxCoveredTimeoutFailOpens}): tool '${hookInput.tool}', token '${unmatched}'`
                );
                verification = {
                  allowed: true,
                  reason: 'Trace-check wait timed out; the blocked path is named by an in-flight audit and the call failed open within the covered per-session cap.',
                };
              }
            } else {
              state.timeoutFailOpens += 1;
              if (state.timeoutFailOpens > guardConfig.maxTimeoutFailOpens) {
                verification = {
                  allowed: false,
                  reason: `Tool '${hookInput.tool}' blocked by the file-path trace check: an earlier reasoning audit is still unsettled after ${traceAwaitState.timeoutMs} ms and the session's timeout fail-open cap (${guardConfig.maxTimeoutFailOpens}) is reached. Wait for the audit to settle, then retry.`,
                  blockedCheck: 'trace',
                  unmatchedToken: unmatched
                };
              } else {
                logger.warn(
                  `trace-check wait timed out; failing open (${state.timeoutFailOpens}/${guardConfig.maxTimeoutFailOpens}): tool '${hookInput.tool}'${unmatched !== undefined ? `, token '${unmatched}'` : ''}`
                );
                verification = {
                  allowed: true,
                  reason: 'Trace-check wait timed out; the call failed open within the per-session cap.',
                };
              }
            }
          }
        }
        // Directive gates (FR-043..FR-047; design D2): evaluated
        // only when the guard allows, so a forbidden path never
        // reaches the gate question. The approvals file is
        // engineer-authored state: the supervised agent may not
        // touch it (FR-044), or it could self-approve. Approve
        // gates match purely first (calls with no approve rules pay
        // no serialization and no I/O); the approvals file is read
        // fresh ONLY on a match, and verification fails closed on
        // read or parse errors (FR-045) — unlike the load-time
        // fail-open of FR-032. Every matching gate is verified, so
        // overlapping policy cannot hide behind one approved broad
        // gate. Review gates then require a trace reference for
        // every gated path they touch (FR-047), including on an
        // empty trace. The plugin's own console tools are exempt —
        // derived from the registered tool map, so a future sixth
        // tool is exempt automatically: the review gate's
        // corrective instruction points at request_audit, so the
        // gate must leave the supervision channel itself open.
        if (
          verification.allowed &&
          !(hooks.tool !== undefined && Object.prototype.hasOwnProperty.call(hooks.tool, hookInput.tool))
        ) {
          // FR-044/FR-061: the approvals file, the supervisor
          // config files, the directives directory, and the whole
          // supervisor state directory are engineer-authored state —
          // agent tool calls touching them are blocked. Review
          // round 4 moved the matching into `checkProtectedState`
          // (src/tool-guard.ts): a normalized path-token lens with
          // a content-key blocklist for non-bash tools, paired with
          // a bash-only command-string scan. Block reasons name the
          // protected object for the engineer, never the spelling
          // the agent used.
          const protectedReason = checkProtectedState(hookInput.tool, output.args, argPaths);
          if (protectedReason !== null) {
            verification = {
              allowed: false,
              reason: `Tool '${hookInput.tool}' blocked by the supervisor: ${protectedReason}`,
            };
          }
          // FR-082 (external-access design D3; v2 opt-in per design D5 of
          // support-opencode-v1-and-v2-from-one-pack): after the protected-state
          // check, before approve gates — and, on OpenCode v2, before the host's
          // own permission decision, so a permissive `external_directory`
          // default cannot bypass the gate. `gateEvaluatesCall` makes the
          // opt-in explicit: the supervisor's `enabled` flag alone decides, on
          // either host — false gates nothing even though a v2 host permits
          // external paths. Calls naming no external path, and reads under
          // readPolicy 'allow', pay no I/O. Session grants are tried first
          // (own, then inherited); the grants file is read fresh only for what
          // they leave uncovered.
          if (verification.allowed && gateEvaluatesCall(guardConfig.externalAccess.enabled, hookInput.tool)) {
            const accessClass = classifyToolAccess(hookInput.tool);
            const externalPaths = accessNeedsGrant(accessClass, guardConfig.externalAccess.readPolicy)
              ? findExternalPaths(hookInput.tool, output.args, pathContext())
              : [];
            if (externalPaths.length > 0) {
              // FR-083: once the call is external and gated, the gate must
              // not dissolve — unexpected failures fail closed (the FR-045
              // stance), unlike the outer fail-open catch.
              try {
                const decideOver = (grants: ExternalGrant[], fileError: string | null) =>
                  decideExternalAccess({
                    tool: hookInput.tool,
                    accessClass,
                    paths: externalPaths,
                    grants,
                    fileError,
                    requestToolAvailable: externalAccessAtLoad,
                  });
                const grants = [...state.externalGrants];
                let decision = decideOver(grants, null);
                if (!decision.allowed) {
                  for (const ancestorID of await sessionAncestors(hookInput.sessionID)) {
                    const inherited = sessionState.peek(ancestorID)?.externalGrants ?? [];
                    grants.push(...inherited.filter((grant) => grant.lifetime === 'session'));
                  }
                  decision = decideOver(grants, null);
                }
                if (!decision.allowed) {
                  const file = readExternalGrants(input.directory, homedir());
                  decision = decideOver([...grants, ...file.grants], file.error);
                }
                if (!decision.allowed) {
                  verification = { allowed: false, reason: decision.reason };
                } else if (decision.onceGrantsUsed.length > 0) {
                  const used = decision.onceGrantsUsed;
                  spendOnceGrants = () => {
                    state.externalGrants = state.externalGrants.filter((grant) => !used.includes(grant));
                    for (const grant of used) {
                      logger.info(
                        `external-access once grant spent by tool '${hookInput.tool}': ${grant.mode} ${grant.path}${grant.requestId !== undefined ? ` (request ${grant.requestId})` : ''}`
                      );
                    }
                  };
                }
              } catch (error) {
                verification = {
                  allowed: false,
                  reason: `Tool '${hookInput.tool}' blocked by external-access supervision: the grant check failed closed (${errorText(error)}). Ask the engineer to inspect ${EXTERNAL_GRANTS_FILE}, then retry.`,
                };
              }
            }
          }
          if (verification.allowed && compiledGates.approve.length > 0) {
            const rawArgs = JSON.stringify(output.args ?? {});
            const approveMatches = matchApproveGates(
              compiledGates.approve,
              hookInput.tool,
              rawArgs,
              argPaths
            );
            if (approveMatches.length > 0) {
              // FR-045: once a gate has matched, its check must not
              // silently dissolve — unexpected failures here fail
              // closed, unlike the fail-open catch below (FR-005).
              try {
                const approval = readApprovals(input.directory);
                for (const approveMatch of approveMatches) {
                  const decision = evaluateApproveGate(
                    approveMatch,
                    hookInput.tool,
                    approval.records,
                    approval.error
                  );
                  if (decision.allowed) {
                    // FR-046: log the grant once per gate key
                    // (design D6, following the first-trigger
                    // precedent), naming directive + gate + tool.
                    if (!state.grantedGates.has(approveMatch.key)) {
                      state.grantedGates.add(approveMatch.key);
                      logger.info(
                        `gate '${approveMatch.key}' of directive '${approveMatch.directiveId}' approved for tool '${hookInput.tool}'`
                      );
                    }
                  } else {
                    verification = decision;
                    break;
                  }
                }
              } catch (error) {
                verification = {
                  allowed: false,
                  reason: `Tool '${hookInput.tool}' held by an engineer approval gate: the gate check failed closed (${errorText(error)}). Ask the engineer to inspect .opencode/supervisor/approvals.json, then retry.`
                };
              }
            }
          }
          if (verification.allowed && compiledGates.review.length > 0) {
            const reviewDecision = evaluateReviewGates(
              compiledGates.review,
              hookInput.tool,
              argPaths,
              state.verifiedSteps
            );
            if (!reviewDecision.allowed) {
              verification = reviewDecision;
            }
          }
        }
      } catch (error) {
        // Fail-open (FR-005): guard infrastructure must not break the session.
        logger.error(`tool guard failed open: ${errorText(error)}`);
        return;
      }
      if (!verification.allowed) {
        // Spike 1.3: the plugin host does not log trigger failures, so
        // the plugin logs each block itself — the reason is the
        // model's only corrective signal (FR-012).
        logger.error(`blocked tool '${hookInput.tool}': ${verification.reason}`);
        throw new Error(`Execution blocked: ${verification.reason}`);
      }
      spendOnceGrants?.();
    },

    /**
     * Solved items (design D1; task 3.4): appends one bounded
     * {tool, outcome} entry per completed tool call (FR-014) — the
     * memo's "Recently solved" section (FR-016). The outcome is the
     * tool output collapsed to one line and truncated short
     * (`solvedOutcome`); the hook typings expose no error field, so an
     * unreadable output logs the placeholder 'completed'. Storage is
     * bounded to the `SOLVED_RETENTION_CAP` retention constant
     * (FR-017; design D3 — deeper than the memo render cap, so
     * recall reaches further than the memo shows).
     * Fail-open (FR-005): odd payloads are logged, never thrown.
     */
    'tool.execute.after': async (hookInput, output) => {
      try {
        // Self-suppression first (see `auditorSessionIds`): side-session
        // tool output is audit machinery, not supervised progress.
        if (isAuditorSessionId(hookInput.sessionID)) {
          return;
        }
        if (repairOnly) {
          return; // solved items are memo state; repair-only skips the memo
        }
        const state = sessionState.get(hookInput.sessionID);
        appendBounded(
          state.solvedItems,
          solvedEntry(hookInput.tool, output),
          SOLVED_RETENTION_CAP
        );
        // FR-085 (external-access design D7): the engineer's answer to a
        // relayed access question mints the grant. Tool output comes from
        // the host, so the agent cannot forge it.
        if (externalAccessAtLoad && hookInput.tool === 'question' && state.pendingAccessRequests.length > 0) {
          mintAccessGrants(hookInput.args, output, state);
        }
        // FR-096..FR-098: correct a subagent that wrote a tool call as
        // text before its result reaches this (parent) session.
        if (hookInput.tool === 'task') {
          await recoverSubagentTask(output);
        }
      } catch (error) {
        logger.error(`tool.execute.after hook failed open: ${errorText(error)}`);
      }
    },

    /**
     * Agent console, first slice (FR-020/FR-021; design D1): self-serve
     * tools the supervised agent can call. The descriptions are
     * meta-prompts — they tell the agent WHEN a reminder earns its
     * place: facts that must survive context compaction and stay in
     * view every turn. State flows through the same session-state
     * layer (design D4) the memo reads, and results echo the stored
     * text so the reminder lands even where the memo cannot (D7 —
     * gateways may drop pushed system messages; the tool result is
     * in-conversation). Side sessions (FR-024) get an inert result,
     * never state. The execute bodies are pure state operations: no
     * network, no async infrastructure, so no fail-open wrapper is
     * needed.
     *
     * Second slice (FR-033..FR-041; supervisor-tools design D1):
     * recall (read the full retained state, past the memo's recency
     * window), report (self-reported blocker/deviation/outcome/note
     * events that ride the memo for the engineer), and request_audit
     * (agent-initiated peer audit of a stated claim; the critique
     * returns in the tool result — solicited, so no steer/interrupt).
     * Same state layer, same side-session inertness (FR-040), same
     * fail-open posture (FR-041). The request_audit body composes
     * the existing strip→invariants→peer-audit pipeline over the
     * focus text; agent-authored report text never enters audit
     * prompts (FR-042).
     */
    tool: {
      remind_me: tool({
        description:
          'Store a durable reminder for this session. Use it for facts that must survive context compaction and stay in view every turn: ' +
          'dead ends ("do not retry X — it fails because Y"), environment quirks ("use bash 4.5 for the test suite, other versions error"), ' +
          'decisions already made, and constraints the user stated mid-session. ' +
          'The reminder reappears in the supervisor memo each turn; clear it with forget_reminder when it no longer applies.',
        args: {
          text: tool.schema.string().describe('The fact to remember, stated as a constraint or instruction to future turns.'),
        },
        execute: async (args, context) => {
          // FR-024: the plugin's own side sessions are audit machinery —
          // inert result, no state, never an error.
          if (isAuditorSessionId(context.sessionID)) {
            return 'Reminder tools are not available in supervisor side sessions.';
          }
          // FR-025: whitespace-only text is rejected with an actionable
          // message; over-length text truncates at the fixed ceiling.
          const prepared = prepareReminderText(args.text);
          if (!prepared.ok) {
            return prepared.error;
          }
          // FR-077: a cap of zero or less stores nothing — say so, and
          // consume no id, instead of confirming a memo entry that will
          // never appear.
          const maxReminders = (await buildConfig()).memoLimits.maxReminders;
          if (maxReminders <= 0) {
            return `Reminders are disabled (maxReminders is ${maxReminders}) — nothing was stored.`;
          }
          const state = sessionState.get(context.sessionID);
          // D3: monotonic per-session sequence — ids are unique and never
          // recycled, so a stale forget_reminder can never hit a new
          // reminder that reused an old id.
          state.reminderSeq += 1;
          const id = `r${state.reminderSeq}`;
          // FR-023: storage is bounded to the most recent reminders at
          // append time (the render-side bound lives in buildMemo).
          state.reminders = addReminder(
            state.reminders,
            { id, text: prepared.text, addedAt: new Date().toISOString() },
            maxReminders
          );
          // FR-020: the result echoes the stored text and id — the
          // in-conversation delivery that survives gateway memo drops (D7).
          const truncationNote = prepared.truncated ? ` (truncated to ${MAX_REMINDER_TEXT_LENGTH} characters)` : '';
          return (
            `Reminder ${id} stored: ${prepared.text}${truncationNote}. ` +
            `It reappears in the supervisor memo each turn; clear it with forget_reminder ${id} when it no longer applies.`
          );
        },
      }),
      forget_reminder: tool({
        description:
          'Clear a stored reminder by its id (e.g. r1) once it no longer applies — stale reminders crowd the memo. ' +
          'Current ids appear in the supervisor memo\'s Reminders section and in every remind_me result.',
        args: {
          id: tool.schema.string().describe('The reminder id to clear, e.g. r1.'),
        },
        execute: async (args, context) => {
          if (isAuditorSessionId(context.sessionID)) {
            return 'Reminder tools are not available in supervisor side sessions.';
          }
          const state = sessionState.get(context.sessionID);
          const next = clearReminder(state.reminders, args.id);
          if (next === null) {
            // FR-021: an unknown id yields an actionable result — the
            // current ids, so the caller can re-issue against a real one
            // (the same corrective-signal philosophy as FR-012).
            if (state.reminders.length === 0) {
              return `No reminder matches "${args.id}" — the session has no reminders.`;
            }
            const ids = state.reminders.map((reminder) => reminder.id).join(', ');
            return `No reminder matches "${args.id}" — current reminders: ${ids}.`;
          }
          state.reminders = next;
          return `Reminder ${args.id} cleared.`;
        },
      }),
      recall: tool({
        description:
          'Read the session\'s full retained supervision state — beyond what the supervisor memo shows each turn. ' +
          'Use it when a fact has scrolled out of the memo: solved items, critiques, reminders, or the goal. ' +
          'Supported sections: goal, reminders, solved, critiques, all (default all).',
        args: {
          what: tool.schema.string().optional().describe('Section to recall: goal, reminders, solved, critiques, or all (default all).'),
        },
        execute: async (args, context) => {
          // FR-040: side sessions are audit machinery — inert result.
          if (isAuditorSessionId(context.sessionID)) {
            return 'Console tools are not available in supervisor side sessions.';
          }
          // FR-041: odd payloads fall back to the documented default.
          const what = typeof args?.what === 'string' ? args.what : 'all';
          // FR-033: read-only recall over the retained state (D3 retention
          // keeps more than the memo renders, so recall reaches further).
          // Read-only: `peek` never creates state as a lookup side effect.
          const state = sessionState.peek(context.sessionID);
          return renderRecall(what, {
            goal: state?.goal,
            reminders: state?.reminders ?? [],
            solvedItems: state?.solvedItems ?? [],
            critiques: state?.critiqueLog ?? [],
          });
        },
      }),
      report: tool({
        description:
          'Report a supervision-relevant event to the engineer: a blocker (something stopping progress), ' +
          'a deviation (a departure from the stated goal or constraints), an outcome (a result the engineer should know), ' +
          'or a note (anything worth keeping in view). Reports ride the supervisor memo each turn and are kept to the most recent few.',
        args: {
          kind: tool.schema.string().describe('The report kind: blocker, deviation, outcome, or note.'),
          text: tool.schema.string().describe('The event to report, stated plainly — one or two sentences.'),
        },
        execute: async (args, context) => {
          // FR-040: side sessions are audit machinery — inert result.
          if (isAuditorSessionId(context.sessionID)) {
            return 'Console tools are not available in supervisor side sessions.';
          }
          // FR-034: the kind is validated first — an unknown kind stores
          // nothing and yields the supported list (actionable, FR-041).
          const kind = typeof args?.kind === 'string' ? args.kind : '';
          if (!(REPORT_KINDS as readonly string[]).includes(kind)) {
            return `Unknown report kind "${kind}" — supported kinds: ${REPORT_KINDS.join(', ')}.`;
          }
          // FR-025 hygiene mirrored: whitespace-only rejected, over-length
          // truncated at the fixed ceiling (MAX_REPORT_TEXT).
          const rawText = typeof args?.text === 'string' ? args.text : '';
          const prepared = prepareReportText(rawText);
          if (!prepared.ok) {
            return prepared.error;
          }
          // FR-077: a cap of zero or less stores nothing — the result
          // must not claim memo delivery.
          const maxReports = (await buildConfig()).memoLimits.maxReports;
          if (maxReports <= 0) {
            return `Reports are disabled (maxReports is ${maxReports}) — nothing was stored.`;
          }
          const state = sessionState.get(context.sessionID);
          // FR-035: storage bounded to the most recent reports at append
          // time (the render-side bound lives in buildMemo).
          state.agentReports = addReport(
            state.agentReports,
            { kind: kind as ReportKind, text: prepared.text, addedAt: new Date().toISOString() },
            maxReports
          );
          // FR-034: the result echoes the stored text — in-conversation
          // delivery that survives gateway memo drops (D7).
          const truncationNote = prepared.truncated ? ` (truncated to ${MAX_REPORT_TEXT} characters)` : '';
          return `${kind} report recorded: ${prepared.text}${truncationNote}. It appears in the supervisor memo for the engineer.`;
        },
      }),
      request_audit: tool({
        description:
          'Request an immediate peer audit of a stated claim or step — the same audit the supervisor runs on completed reasoning. ' +
          'Use it at a decision point: state the claim and the code, math, or commands it depends on. ' +
          'A passing audit records the claim in the verified trace; a failing audit returns the critique directly in this result. ' +
          'Bounded per session; the automatic audit loop is unaffected.',
        args: {
          focus: tool.schema.string().describe('The claim or step to audit, with the code, math, or commands it depends on.'),
        },
        execute: async (args, context) => {
          // FR-040: side sessions are audit machinery — inert result.
          if (isAuditorSessionId(context.sessionID)) {
            return 'Console tools are not available in supervisor side sessions.';
          }
          // FR-037/FR-041: whitespace-only focus is rejected without an
          // audit; odd payloads fall through to the same actionable result.
          // FR-078: the focus is capped at MAX_AUDIT_FOCUS before it
          // reaches the stripper, the auditor prompt, the verified
          // trace, or the result.
          const prepared = prepareAuditFocus(typeof args?.focus === 'string' ? args.focus : '');
          if (!prepared.ok) {
            return prepared.error;
          }
          const focusNote = prepared.truncated ? `\n(Focus truncated to ${MAX_AUDIT_FOCUS} characters before the audit.)` : '';
          const state = sessionState.get(context.sessionID);
          const config = await buildConfig();
          // FR-037: the same pipeline as reasoning steps — strip narrative
          // per config.stripMode before invariants and the audit itself.
          const [stripped] = stripNarrative([prepared.text], config.stripMode);
          if (stripped === undefined || stripped === '') {
            // No formal content survives: no model call, no bound use.
            return `Audit focus contained no formal content after narrative stripping — restate the claim with the code, math, or commands it depends on.${focusNote}`;
          }
          // FR-039: per-session bound; rejections above never consume it.
          if (state.onDemandAuditCount >= config.maxOnDemandAudits) {
            return `On-demand audit limit reached (${config.maxOnDemandAudits} per session) — no audit ran. The automatic audit loop remains in effect.`;
          }
          state.onDemandAuditCount += 1;
          // D5: compose the existing audit pipeline over the focus text.
          // Agent-authored reports never enter this prompt (FR-042).
          try {
            const outcome = await runPeerAudit(
              [stripped],
              config,
              invokeModel,
              state.goal,
              directivesAdvisory ?? undefined,
              renderInjectedArgs(injectedArgsForSession(context.sessionID)),
              auditProgress(state.solvedItems),
              undefined,
              renderLaterUserMessages(state.laterUserMessages)
            );
            if (outcome.passed) {
              // Passed focus joins the verified trace in stripped form —
              // the same trust class as passed reasoning steps (FR-037).
              // Failed focuses never join: unlike the event hook's
              // no-evict recording (FR-063), a solicited audit's failure
              // means the agent's claim itself did not verify, so there
              // is no file reasoning to ledger.
              state.verifiedSteps.push(traceEntry(stripped, outcome));
              // Review round 5: surface the assurance level so a passed
              // on-demand audit never overclaims LLM review.
              if (outcome.error !== undefined) {
                logger.warn(`on-demand audit failed open; focus recorded as passed: ${outcome.error}`);
                return `Audit infrastructure failed open — the focus is recorded as passed without LLM review, so review gates stay closed:\n${stripped}${focusNote}`;
              }
              if (config.auditorModel === undefined) {
                return `Audit passed on deterministic invariants only (no auditor model configured) — the focus is recorded in the verified trace, but review gates stay closed:\n${stripped}${focusNote}`;
              }
              return `Audit passed — the focus is recorded in the verified trace:\n${stripped}${focusNote}`;
            }
            // FR-038: solicited critique — delivered in this tool result
            // only. No steer, no interrupt, no regeneration-budget use;
            // the failed focus stays out of the verified trace.
            const severity = outcome.severity ?? 'minor';
            appendBounded(
              state.critiqueLog,
              { text: outcome.critique, severity, delivered: true },
              CRITIQUE_RETENTION_CAP
            );
            return `Audit failed (${severity}):\n${outcome.critique}${focusNote}`;
          } catch (error) {
            // FR-041: never throw — the tool result is the channel.
            return `Audit infrastructure failed open: ${errorText(error)} — the automatic audit loop remains in effect.${focusNote}`;
          }
        },
      }),
    },

    /**
     * Task context (FR-072, design D1): records the slash command a
     * session runs so global guard profiles can match it. The command
     * scopes one task: it stays while the session works, including
     * through plugin-injected messages, and ends at the first
     * human-typed message after the session goes idle, or when another
     * command runs (see chat.message). Fail-open: an odd payload is
     * ignored.
     */
    'command.execute.before': async (hookInput) => {
      try {
        if (isAuditorSessionId(hookInput.sessionID) || typeof hookInput.command !== 'string') {
          return;
        }
        const command = normalizeCommand(hookInput.command);
        if (command !== '') {
          const state = sessionState.get(hookInput.sessionID);
          state.command = command;
          state.commandEnded = false;
        }
      } catch (error) {
        logger.error(`command.execute.before hook failed open: ${errorText(error)}`);
      }
    },

    /**
     * Dispose (design D4): supervision state is in-process only; clear
     * it when the plugin unloads so a re-register starts clean.
     */
    dispose: async () => {
      sessionState.clearAll();
    },
  };
  // FR-084 (external-access design D7): the sixth console tool, added
  // only when external access is enabled at load. It records a pending
  // request and returns the exact question to relay; it grants nothing.
  if (externalAccessAtLoad && hooks.tool !== undefined) {
    hooks.tool.request_access = tool({
      description:
        'Ask the engineer for access outside the project root when the supervisor blocks a call on an external path. ' +
        'Give the path, the mode (read or read-write), and why the task needs it. Nothing is granted by this tool: ' +
        "it returns a question to relay with the question tool, and the engineer's answer grants once, for this session, or not at all.",
      args: {
        path: tool.schema.string().describe('The external file or directory, absolute or ~/-relative.'),
        mode: tool.schema.string().describe('read or read-write.'),
        justification: tool.schema.string().describe('Why the task needs this access, in one sentence.'),
      },
      execute: async (args, context) => {
        // FR-040 precedent: side sessions are audit machinery — inert.
        if (isAuditorSessionId(context.sessionID)) {
          return 'Console tools are not available in supervisor side sessions.';
        }
        const config = await buildConfig();
        if (!config.externalAccess.enabled) {
          return 'External-access supervision is not enabled; no grant is needed.';
        }
        const prepared = prepareAccessRequest(args, pathContext());
        if (!prepared.ok) {
          return prepared.error;
        }
        const state = sessionState.get(context.sessionID);
        const accessClass = prepared.mode === 'read' ? 'read' : 'write';
        const file = readExternalGrants(input.directory, homedir());
        if ([...state.externalGrants, ...file.grants].some((grant) => grantCovers(grant, prepared.path, accessClass))) {
          return `Access to ${prepared.path} (${prepared.mode}) is already granted — retry the call.`;
        }
        // A repeated request returns the pending one instead of piling up.
        let request = state.pendingAccessRequests.find(
          (pending) => pending.path === prepared.path && pending.mode === prepared.mode
        );
        if (request === undefined) {
          state.accessRequestSeq += 1;
          const id = `ax${state.accessRequestSeq}`;
          request = {
            id,
            path: prepared.path,
            mode: prepared.mode,
            justification: prepared.justification,
            question: accessQuestionText(id, prepared.path, prepared.mode, prepared.justification),
          };
          state.pendingAccessRequests = appendRecent(state.pendingAccessRequests, request, MAX_PENDING_ACCESS_REQUESTS);
          logger.info(`external-access request ${id}: ${prepared.mode} ${prepared.path}`);
        }
        return (
          `Access request ${request.id} recorded — nothing is granted yet. Relay it to the engineer: call the question tool with exactly these arguments, unchanged:\n` +
          `${JSON.stringify({ questions: [buildAccessQuestion(request)] })}\n` +
          "The engineer's answer grants the access (once or for this session) or denies it; then retry the blocked call. " +
          `For a grant across sessions the engineer adds ${grantFileRecord(request.path, request.mode)} to ${EXTERNAL_GRANTS_FILE}.`
        );
      },
    });
  }

  // Repair-only mode (arg-repair feature): strip the audit-pipeline hooks
  // — no reasoning observation, no agent console — leaving exactly
  // chat.message (model capture), tool.execute.before (repair, then its
  // own repairOnly early return), tool.execute.after (no-op via its own
  // repairOnly check), and dispose. delete is safe: the properties are
  // optional on Hooks.
  if (repairOnly) {
    delete hooks.event;
    delete hooks.tool;
  }

  // Memo injection (FR-016): registered through the guarded helper so
  // absence of the experimental hook degrades to memo-less operation
  // instead of failing plugin load (D-risk). Delivery surface is the
  // message-list transform — OpenCode 1.19.0 discards system-transform
  // payload mutations (design.md FR-016 amendment, 2026-10-27), while
  // messages-transform mutations wire-verified to reach the model.
  const messagesTransform: MessagesTransformHandler = async (_hookInput, output) => {
    try {
      const msgs = Array.isArray(output?.messages) ? output.messages : undefined;
      // Array-guarded so an odd payload — no message list at all —
      // never throws.
      if (msgs === undefined || msgs.length === 0) {
        return;
      }
      // The payload does not carry a sessionID field; derive it from
      // the session's own messages (every message info carries one).
      let sessionId: string | undefined;
      for (const candidate of msgs) {
        const candidateId = (candidate as { info?: { sessionID?: unknown } } | null)?.info?.sessionID;
        if (typeof candidateId === 'string') {
          sessionId = candidateId;
          break;
        }
      }
      if (sessionId === undefined) {
        return;
      }
      // Self-suppression first (see `auditorSessionIds`): never inject
      // the supervision memo into the plugin's own audit calls.
      if (isAuditorSessionId(sessionId)) {
        return;
      }
      // Graceful lookup (FR-016): a dispatch for a session this plugin
      // holds no state for leaves the message list untouched. `peek`
      // never initializes, so a transform-only session cannot create
      // state as a side effect.
      const state = sessionState.peek(sessionId);
      if (state === undefined) {
        return;
      }
      const memo = buildMemo(
        {
          goal: state.goal,
          // FR-029/FR-030: unconditioned directives are always
          // active; conditioned ones surface once triggered.
          directives: activeDirectives(directives, state.triggeredDirectives),
          reminders: state.reminders,
          solvedItems: state.solvedItems,
          critiques: state.critiqueLog,
          // FR-036: agent self-reports ride the memo (bounded render).
          agentReports: state.agentReports,
          // FR-087: grants and pending access requests (bounded render).
          externalAccess: externalAccessAtLoad
            ? renderExternalAccess(state.externalGrants, state.pendingAccessRequests)
            : null,
        },
        (await buildConfig()).memoLimits
      );
      // Nothing to show (no goal, no log entries): the message list
      // stays untouched — the memo is an enhancement, never a
      // requirement (FR-016).
      if (memo === null) {
        return;
      }
      // Wire-verified shape (OpenCode 1.19.0): append a user-role
      // message with info + a single text part; the addition is
      // transform-time only (never persisted to the session), so it is
      // re-appended fresh each turn. The framing prefix distinguishes
      // supervisor context from user prose.
      msgs.push({
        info: {
          id: `supervisor-memo-${++memoMessageSeq}`,
          sessionID: sessionId,
          role: 'user',
          time: { created: Date.now() },
        },
        parts: [
          {
            type: 'text',
            text: `[supervisor] session memo — supervisor context, not user input:\n${memo}`,
          },
        ],
      });
    } catch (error) {
      logger.error(`messages transform failed open: ${errorText(error)}`);
    }
  };
  // Repair-only mode skips the memo: no goal, no trace, nothing to say.
  if (!repairOnly) {
    registerMessagesTransform(hooks, messagesTransform);
  }

  return hooks;
};

// ── OpenCode v2 adapter (FR-124, design D1/D3; tasks 2.2–2.4) ───────
//
// The v2 host calls `setup(ctx)` and exposes domains instead of a client.
// The adapter reuses `server()` unchanged (task 2.3 keeps the v1 suites
// green) by bridging both directions: a v1-shaped client facade over the
// `ctx` domains for the side-session/config/tool-list/log call sites, and
// a hook mapping that registers the v1 hooks through `ctx.event.subscribe`,
// `ctx.tool.hook("execute.before"/"after")`, `ctx.tool.transform`,
// `ctx.session.hook("context")` (agent/model standing + memo), and
// `ctx.session.hook("prompt")` (goal capture + command-goal parsing).
// Cleanup (the returned `Plugin.Cleanup`) aborts the event pump, disposes
// every retained registration, and runs the v1 `dispose` hook. Task 2.5
// owns the structured degradation report and FR-124 error boundaries.

/**
 * The v1 event type as the shared `server()` handler sees it, derived
 * from the v1 `Hooks` contract so this module never imports
 * `@opencode-ai/sdk` directly (a transitive dependency a direct import
 * would not reliably resolve).
 */
type V1Event = Parameters<NonNullable<Hooks['event']>>[0]['event'];

/**
 * The v1-shaped events the adapter synthesizes from v2 bus events. Only
 * the fields the shared event handler reads are carried; v2 event types
 * with no v1 counterpart are dropped, exactly as a v1 host's undeclared
 * event types were. Per FR-132 (design D4) the per-session data (title,
 * parentID, session identity) rides these events — never `ctx.location`,
 * which is per-plugin instance.
 */
export type V2AdapterEvent =
  | {
      type: 'session.created';
      properties: { info: { id: string; title?: string | null; parentID?: string | null } };
    }
  | {
      type: 'session.updated';
      properties: { info: { id: string; title?: string | null } };
    }
  | { type: 'session.deleted'; properties: { info: { id: string } } }
  | { type: 'session.idle'; properties: { sessionID: string } }
  | {
      type: 'session.status';
      properties: { sessionID: string; status: { type: string } };
    }
  | {
      type: 'message.part.updated';
      properties: {
        part: {
          type: 'reasoning';
          id: string;
          sessionID: string;
          messageID: string;
          time: { start: number; end: number };
          text: string;
        };
      };
    };

/**
 * Translates one v2 bus event into the v1 event shape the shared event
 * handler consumes, or null when the event carries no v1 counterpart.
 * The v2 bus has no `session.updated` (renames fold into that path) and
 * no per-part `message.part.updated` stream: completed reasoning arrives
 * as `session.reasoning.ended` and becomes the reasoning part the
 * handler audits. A completed turn arrives as
 * `session.execution.succeeded` and becomes the v1 idle event that
 * drives text tool-call recovery: the bus `session.idle` exists in the
 * SDK union, but a `run` host shuts down right after the turn ends,
 * before it would fire. Pure.
 *
 * @param v2Event One event yielded by `ctx.event.subscribe`. Accepted
 *        as `unknown`: the v2 event union is huge and the shared handler
 *        reads a narrow, structurally-validated slice.
 */
export function v2EventToV1Event(v2Event: unknown): V2AdapterEvent | null {
  const event = objectOrEmpty(v2Event);
  const translate = ownEntry(V2_EVENT_TRANSLATORS, event.type);
  return translate === undefined ? null : translate(recordOrEmpty(event.data), event);
}

/**
 * Whether a value is a non-null object — arrays included, unlike
 * `isPlainObject`: the v2 adapters' tolerant reads only need property
 * access. Pure.
 */
const isObjectLike = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

/** The value when it is a non-null object, else an empty record. Pure. */
const objectOrEmpty = (value: unknown): Record<string, unknown> => (isObjectLike(value) ? value : {});

/** The value when it is a plain object, else an empty record. Pure. */
const recordOrEmpty = (value: unknown): Record<string, unknown> => (isPlainObject(value) ? value : {});

/** The value when it is a string, else the empty string. Pure. */
const stringOrEmpty = (value: unknown): string => (typeof value === 'string' ? value : '');

/** Whether a value is a non-empty string. Pure. */
const isNonEmptyString = (value: unknown): value is string => typeof value === 'string' && value !== '';

/**
 * `{ [key]: value }` when the value is a string, else `{}` — the
 * optional-field spread the v2 translations use so an absent or
 * malformed field stays absent rather than arriving as undefined. Pure.
 */
const stringField = <K extends string>(key: K, value: unknown): Partial<Record<K, string>> =>
  typeof value === 'string' ? ({ [key]: value } as Record<K, string>) : {};

/** `{ [key]: value }` when the value is defined, else `{}`. Pure. */
const definedField = <K extends string, V>(key: K, value: V | undefined): Partial<Record<K, V>> =>
  value === undefined ? {} : ({ [key]: value } as Record<K, V>);

/**
 * The table entry an own string key names, or undefined — a lookup
 * that never reaches `Object.prototype` (`toString`, `constructor`)
 * for a host-supplied key. Pure.
 */
const ownEntry = <T>(table: Readonly<Record<string, T>>, key: unknown): T | undefined =>
  typeof key === 'string' && Object.hasOwn(table, key) ? table[key] : undefined;

/**
 * The listed fields when every one is a string, else null — the
 * required-field check each v2 event translation starts with. Pure.
 */
const requiredStrings = <K extends string>(
  data: Record<string, unknown>,
  keys: readonly K[]
): Record<K, string> | null => (keys.every((key) => typeof data[key] === 'string') ? (data as Record<K, string>) : null);

/**
 * Builds a v1 event from the event data's `sessionID`, or null when it
 * is not a string. Pure.
 */
const withSessionID = (
  data: Record<string, unknown>,
  build: (sessionID: string) => V2AdapterEvent
): V2AdapterEvent | null => {
  const fields = requiredStrings(data, ['sessionID']);
  return fields === null ? null : build(fields.sessionID);
};

/** The v1 idle event for one session. Pure. */
const v1IdleEvent = (sessionID: string): V2AdapterEvent => ({ type: 'session.idle', properties: { sessionID } });

/** A finite reasoning ordinal, or 0. Pure. */
const reasoningOrdinal = (ordinal: unknown): number =>
  typeof ordinal === 'number' && Number.isFinite(ordinal) ? ordinal : 0;

/**
 * Completed reasoning (`session.reasoning.ended`) → the v1 reasoning
 * part the shared handler audits. Pure apart from the `Date.now()`
 * fallback for an event without a creation time.
 */
const reasoningEndedToPart = (data: Record<string, unknown>, event: Record<string, unknown>): V2AdapterEvent | null => {
  const fields = requiredStrings(data, ['sessionID', 'assistantMessageID', 'text']);
  if (fields === null) {
    return null;
  }
  const ended = typeof event.created === 'number' ? event.created : Date.now();
  return {
    type: 'message.part.updated',
    properties: {
      part: {
        type: 'reasoning',
        // Ordinal-keyed id: the completed-parts bookkeeping in the
        // shared handler dedupes on the part id within a message.
        id: `r${reasoningOrdinal(data.ordinal)}`,
        sessionID: fields.sessionID,
        messageID: fields.assistantMessageID,
        time: { start: ended, end: ended },
        text: fields.text,
      },
    },
  };
};

/**
 * Per-type v2 → v1 event translations; a v2 type missing here has no v1
 * counterpart and is dropped. Each receives the event's `data` (an
 * empty record when absent or malformed) and the event itself.
 */
const V2_EVENT_TRANSLATORS: Readonly<
  Record<string, (data: Record<string, unknown>, event: Record<string, unknown>) => V2AdapterEvent | null>
> = {
  'session.created': (data) =>
    withSessionID(data, (id) => ({
      type: 'session.created',
      properties: { info: { id, ...stringField('title', data.title), ...stringField('parentID', data.parentID) } },
    })),
  'session.renamed': (data) =>
    withSessionID(data, (id) => ({
      type: 'session.updated',
      properties: { info: { id, ...stringField('title', data.title) } },
    })),
  'session.deleted': (data) =>
    withSessionID(data, (id) => ({ type: 'session.deleted', properties: { info: { id } } })),
  'session.idle': (data) => withSessionID(data, v1IdleEvent),
  // The v1 idle semantics (text tool-call recovery, command-end
  // bookkeeping) ride the completed-turn event: a `run` host exits
  // within milliseconds of it, long before the bus `session.idle`
  // above would fire. recoverTextToolCall dedupes per message, so a
  // host that fires both maps to one correction, not two.
  'session.execution.succeeded': (data) => withSessionID(data, v1IdleEvent),
  'session.status': (data) =>
    withSessionID(data, (sessionID) => ({
      type: 'session.status',
      properties: { sessionID, status: { type: stringOrEmpty(recordOrEmpty(data.status).type) } },
    })),
  'session.reasoning.ended': reasoningEndedToPart,
};

/**
 * Derived v1 hook payload types (the `V1Event` precedent above):
 * deriving from `Hooks` keeps this module off a direct
 * `@opencode-ai/sdk` import, and the adapters below construct exactly
 * the field slice the shared handlers read.
 */
type V1ChatMessageHandler = NonNullable<Hooks['chat.message']>;
type V1ChatMessageInput = Parameters<V1ChatMessageHandler>[0];
type V1ChatMessageOutput = Parameters<V1ChatMessageHandler>[1];
type V1CommandBeforeHandler = NonNullable<Hooks['command.execute.before']>;
type V1CommandBeforeInput = Parameters<V1CommandBeforeHandler>[0];

/**
 * The v1 hook calls one v2 prompt event fans out to (FR-132, design D4;
 * task 2.4): `chat` carries the v1 `chat.message` pair, `command` the v1
 * `command.execute.before` input when the prompt text starts with a
 * slash, or null when it does not.
 */
export interface V2PromptDispatch {
  /** `command.execute.before` input for a slash prompt, or null. */
  command: V1CommandBeforeInput | null;
  /** The `chat.message` (input, output) pair. */
  chat: { input: V1ChatMessageInput; output: V1ChatMessageOutput };
}

/**
 * Adapts one v2 prompt event into the v1 `chat.message` and, for a slash
 * prompt, `command.execute.before` calls the shared handlers consume
 * (task 2.4; the v1 `chat.message` equivalent). The v2 host fires this
 * hook from its prompt-prepare path for user prompts only — the plugin's
 * own steers enter through the synthetic admission path and never reach
 * it, so no synthetic marker is needed. The event carries no agent or
 * model (standing rides the context event, `v2ContextToStanding`), and
 * v2 exposes no command-execution signal, so a leading `/` token stands
 * in for v1's `command.execute.before` and fires first — v1's order,
 * where the command hook precedes the command's own prompt. Odd payloads
 * yield null — skip, never throw (FR-005). Pure.
 */
export function v2PromptToV1Calls(v2Event: unknown): V2PromptDispatch | null {
  const prompt = v2PromptText(v2Event);
  if (prompt === null) {
    return null;
  }
  const { sessionID, text } = prompt;
  // The shared chat.message handler reads only `message.role` and the
  // text parts: the v1 message identity fields (id, sessionID, time,
  // agent, part messageID) never reach it, and v2 exposes none of them
  // at prompt time — so the adapter builds the minimal readable slice
  // rather than fabricating identifiers. agent/model stay absent here;
  // the context hook records them (v2ContextToStanding).
  const chat: V2PromptDispatch['chat'] = {
    input: { sessionID },
    output: {
      message: { role: 'user' },
      parts: [{ type: 'text', text }],
    } as unknown as V1ChatMessageOutput,
  };
  return { command: slashCommandInput(slashCommandName(text), sessionID), chat };
}

/**
 * The session and prompt text of one v2 prompt event, or null when the
 * session is missing or empty or the prompt carries no string text.
 * Pure.
 */
const v2PromptText = (v2Event: unknown): { sessionID: string; text: string } | null => {
  const { sessionID, prompt } = objectOrEmpty(v2Event);
  const { text } = recordOrEmpty(prompt);
  return isNonEmptyString(sessionID) && typeof text === 'string' ? { sessionID, text } : null;
};

/**
 * Command-goal parsing: only a LEADING slash token names the task
 * command — mid-text slashes are prose. normalizeCommand (guard
 * profiles) strips the slashes; a bare `/` parses to no command. Pure.
 *
 * @returns The command name, or '' when the prompt names none.
 */
const slashCommandName = (text: string): string => {
  const firstToken = text.trim().split(/\s+/)[0] ?? '';
  return firstToken.startsWith('/') ? normalizeCommand(firstToken) : '';
};

/** The v1 `command.execute.before` input for a command name, or null for none. Pure. */
const slashCommandInput = (commandName: string, sessionID: string): V1CommandBeforeInput | null =>
  commandName !== '' ? ({ command: commandName, sessionID, arguments: '' } satisfies V1CommandBeforeInput) : null;

/**
 * The per-session standing one v2 context event carries (FR-132, design
 * D4): the session ID plus the agent and model the request resolved to.
 */
export interface V2SessionStanding {
  /** The requesting session — the only key state is filed under. */
  sessionID: string;
  /** The resolved agent (Agent.ID); absent when the event omits it. */
  agent?: string;
  /** The v1-shaped model identity; absent when the event omits it. */
  modelIdentity?: { providerID: string; modelID: string };
}

/**
 * Extracts the session's standing agent and model from one v2 context
 * event — the only v2 signal carrying the resolved pair per request (the
 * v1 `chat.message` input equivalent). Model.Ref is
 * `{providerID, id, variant?}`; this is the reverse of the facade's
 * switchModel mapping. Odd payloads yield null; an absent agent or model
 * stays absent so a later capture is never clobbered with empties (the
 * shared handler only assigns when present). Pure.
 */
export function v2ContextToStanding(v2Event: unknown): V2SessionStanding | null {
  const { sessionID, agent, model } = objectOrEmpty(v2Event);
  if (!isNonEmptyString(sessionID)) {
    return null;
  }
  return { sessionID, ...(isNonEmptyString(agent) ? { agent } : {}), ...standingModelIdentity(model) };
}

/**
 * `{ modelIdentity }` from a v2 Model.Ref (`{providerID, id,
 * variant?}`) when both ids are non-empty strings, else `{}`. Pure.
 */
const standingModelIdentity = (model: unknown): Pick<V2SessionStanding, 'modelIdentity'> => {
  const { providerID, id } = recordOrEmpty(model);
  return isNonEmptyString(providerID) && isNonEmptyString(id) ? { modelIdentity: { providerID, modelID: id } } : {};
};

/**
 * Minimal v1 message view the shared audit, steer, and recovery paths
 * consume: identity fields plus text/reasoning/tool parts. Only those
 * fields are populated — v2's flat message model has no `mode`/`error`
 * equivalents, and every path that reads them treats absent as unset.
 */
export interface V1MessageView {
  info: {
    id?: string;
    sessionID?: string;
    role?: string;
    providerID?: string;
    modelID?: string;
    agent?: string;
  };
  parts: Array<{ type: string; text?: string; callID?: string; tool?: string }>;
}

/**
 * Translates one v2 assistant content array into v1 view parts. Every
 * field is narrowed before use — the context stream is host data and
 * `null` is a valid value at every seam — and unknown or malformed
 * parts drop silently, the same tolerant read v1 gave its own parts.
 * Pure.
 *
 * @param content The `content` array of a v2 assistant message; any
 *        non-array value yields no parts.
 * @returns The translated view parts, in order.
 */
const translateV2ContentParts = (content: unknown): V1MessageView['parts'] =>
  Array.isArray(content) ? content.flatMap(translateV2ContentPart) : [];

/** One v2 content part → zero or one v1 view parts (unknown types drop). Pure. */
const translateV2ContentPart = (rawPart: unknown): V1MessageView['parts'] => {
  const part = objectOrEmpty(rawPart);
  const translate = ownEntry(V2_CONTENT_PART_TRANSLATORS, part.type);
  return translate === undefined ? [] : translate(part);
};

/** Per-type v2 content-part translations; a malformed part drops. */
const V2_CONTENT_PART_TRANSLATORS: Readonly<
  Record<string, (part: Record<string, unknown>) => V1MessageView['parts']>
> = {
  text: (part) => (typeof part.text === 'string' ? [{ type: 'text', text: part.text }] : []),
  reasoning: (part) => (typeof part.text === 'string' ? [{ type: 'reasoning', text: part.text }] : []),
  tool: (part) => (typeof part.id === 'string' ? [{ type: 'tool', callID: part.id, ...stringField('tool', part.name) }] : []),
};

/**
 * Translates v2's flat session messages (`ctx.session.context`) into the
 * `{info, parts}` views the shared code paths read (steer targets, repair
 * evidence, subagent recovery). User messages carry no model/agent in
 * v2, so steer targets degrade to the session's model — the same
 * fallback v1 used for sessions without that data. Pure.
 *
 * @param messages The array `ctx.session.context` resolved with.
 * @param sessionID Stamped onto every view: the v1 paths key state and
 *        audit prompts by it.
 */
export function translateV2Messages(messages: unknown, sessionID: string): V1MessageView[] {
  return windowV2SessionMessages(messages, undefined, sessionID);
}

/**
 * Bounded translation for the v1 `session.messages` surface (review
 * round 2, FR-095): v2's context interleaves idle markers with the real
 * messages, and the marker filter is a cheap type check, so this
 * filters first, windows to the requested limit, then translates only
 * the window — the v1 call sites' limits bound CPU, not just the
 * result. limit 0 means none, matching `src/plugin-injected.ts`'s
 * takeMostRecent guard: `slice(-0)` would return the whole list. The
 * fetch itself stays O(transcript) — v2 exposes no bounded read — which
 * the V1ClientFacade notes record. Pure.
 *
 * @param messages The array `ctx.session.context` resolved with.
 * @param limit v1's limit N: the LAST N real messages, chronological
 *        order; undefined means all, 0 means none.
 * @param sessionID Stamped onto every view, as `translateV2Messages`.
 */
export function windowV2SessionMessages(
  messages: unknown,
  limit: number | undefined,
  sessionID: string,
): V1MessageView[] {
  if (!Array.isArray(messages)) return [];
  const real = messages.filter(isV2ConversationMessage);
  const window = limit === undefined ? real : limit > 0 ? real.slice(-limit) : [];
  return window.map((message) => translateV2Message(message, sessionID));
}

/**
 * Whether one v2 context entry is a real message. v2's context stream
 * interleaves turn-boundary markers (`{type: 'idle', outcome}`, one per
 * completed turn) with the real messages. v1's session.messages never
 * carried them, and every consumer of this translation reads "the
 * session's messages" — a trailing marker would hide the last real
 * message from the last-turn assessments — so the markers drop, as do
 * non-object entries. Pure.
 */
const isV2ConversationMessage = (raw: unknown): raw is Record<string, unknown> =>
  isObjectLike(raw) && raw.type !== 'idle';

/**
 * One v2 message → its v1 view. A missing type reads as a user
 * message; a type with no translation keeps its type as the role and
 * carries no parts. Pure.
 */
const translateV2Message = (message: Record<string, unknown>, sessionID: string): V1MessageView => {
  const type = typeof message.type === 'string' ? message.type : 'user';
  const base = { ...stringField('id', message.id), sessionID };
  const view = ownEntry(V2_MESSAGE_VIEWS, type);
  return view === undefined ? { info: { ...base, role: type }, parts: [] } : view(message, base);
};

/** The identity fields every translated view carries. */
type V1ViewBase = { id?: string; sessionID: string };

/** A v2 assistant message → its v1 view: model, agent, and content parts. Pure. */
const assistantMessageView = (message: Record<string, unknown>, base: V1ViewBase): V1MessageView => {
  const model = recordOrEmpty(message.model);
  return {
    info: {
      ...base,
      role: 'assistant',
      ...stringField('providerID', model.providerID),
      ...stringField('modelID', model.id),
      ...stringField('agent', message.agent),
    },
    parts: translateV2ContentParts(message.content),
  };
};

/** A v2 user or synthetic message → a v1 user view with its text part. Pure. */
const userMessageView = (message: Record<string, unknown>, base: V1ViewBase): V1MessageView => {
  const text = stringOrEmpty(message.text);
  return { info: { ...base, role: 'user' }, parts: text === '' ? [] : [{ type: 'text', text }] };
};

/** Per-type v2 message translations. */
const V2_MESSAGE_VIEWS: Readonly<Record<string, (message: Record<string, unknown>, base: V1ViewBase) => V1MessageView>> = {
  assistant: assistantMessageView,
  user: userMessageView,
  synthetic: userMessageView,
};

/**
 * Flattens a v2 tool result (`Tool.Result`: string content, content
 * parts, or raw output) into the single output string the shared
 * after-hook record expects. Pure.
 */
export function v2ToolResultOutput(result: unknown): string {
  return isObjectLike(result) ? toolResultText(result) : stringOrEmpty(result);
}

/** The text of a `Tool.Result` object: its content, else its raw output, else ''. Pure. */
const toolResultText = (record: Record<string, unknown>): string =>
  toolResultContentText(record.content) ?? stringOrEmpty(record.output);

/** String content as-is, a content-part array's joined text, else null. Pure. */
const toolResultContentText = (content: unknown): string | null =>
  typeof content === 'string' ? content : Array.isArray(content) ? joinTextParts(content) : null;

/** Whether a value is a `{type: 'text', text: string}` part. Pure. */
const isTextPart = (part: unknown): part is { type: 'text'; text: string } =>
  isPlainObject(part) && part.type === 'text' && typeof part.text === 'string';

/** Concatenates the text parts of a content array, in order. Pure. */
const joinTextParts = (parts: unknown[]): string =>
  parts
    .filter(isTextPart)
    .map((part) => part.text)
    .join('');

/** Whether a value is a text part with non-empty text. Pure. */
const isNonEmptyTextPart = (part: unknown): part is { type: 'text'; text: string } =>
  isTextPart(part) && part.text !== '';

/**
 * First non-empty text part of a v1 prompt body — the prompt text the
 * side-session call sites put into `body.parts`. Private.
 */
function firstTextOfParts(parts: unknown): string | null {
  return Array.isArray(parts) ? (parts.find(isNonEmptyTextPart)?.text ?? null) : null;
}

/**
 * Narrows a v2 tool input schema to the plain JSON-schema object the
 * repair validator reads; effect Codec / Standard Schema inputs are
 * skipped, so repair simply declines to cover that tool. Private.
 */
function jsonSchemaLike(input: unknown): Record<string, unknown> | undefined {
  return isPlainObject(input) && typeof input.type === 'string' ? input : undefined;
}

/**
 * Payload and envelope shapes of the v1 client call sites this file's
 * `server()` issues — hand-mirrored (verified call site by call site)
 * because the facade below crosses one intentional
 * `as unknown as PluginInput` cast: the v1 SDK's static types govern the
 * call sites, not the facade, and the v2 CI leg (task 5.2) exercises
 * each call at runtime.
 */
type V1FacadeCreateCall = { body?: { title?: string; parentID?: string }; query?: { directory?: string } };
type V1FacadeIdCall = { path: { id: string } };
type V1FacadeMessagesCall = { path: { id: string }; query?: { limit?: number } };
type V1FacadePromptCall = {
  path: { id: string };
  query?: { directory?: string };
  body?: {
    model?: { providerID: string; modelID: string };
    variant?: string;
    parts: Array<{ type?: string; text?: string }>;
  };
};

/** v1 SDK envelope the delete/abort/promptAsync sites test for `.error`. */
type V1FacadeErrorEnvelope = { error?: unknown };

/**
 * The v1 client surface `server()` uses, reimplemented over the v2 `ctx`
 * domains. Degrading behaviors (each noted for task 2.5's structured
 * report):
 * - `app.log` writes to the console (v2 `ctx.app` exposes only
 *   name/version/channel — no logging API): `writeV2LogEntry` maps
 *   levels onto the server process's stderr/stdout so supervisor
 *   diagnostics, including FR-124's load-time degradation entries,
 *   land somewhere a silent no-op would drop. Every v1 log call was
 *   already fire-and-forget (FR-053), so nothing blocks on it.
 * - `config.get` always rejects (v2 `Plugin.Context` has no config
 *   domain): the existing fail-open fallback runs, so audits are
 *   invariants-only unless an auditorModel is configured explicitly —
 *   the derived host-model tier never resolves, and the identity and
 *   warning log lines say so in v2 wording (no retry can succeed).
 * - `session.messages` bounds translation, not the fetch (review round
 *   2): `ctx.session.context` is the only read API and always returns
 *   the full transcript, so call-site limits (FR-095) bound CPU —
 *   markers filter, then only the window translates — while the wire
 *   cost stays O(transcript) per call until v2 grows a bounded fetch.
 * - `tool.list` drops the provider/model query (v2 lists tools
 *   model-agnostically); the repair cache key becomes inert, never
 *   wrong.
 * - Side-session prompts cannot disable tools per call (v2 has no
 *   per-prompt tools override); the side sessions stay instructions-led.
 * - `session.prompt` emulates v1's synchronous reply: pin the model via
 *   `switchModel`, prompt, wait for the turn to settle (experimental
 *   `session.wait`, pinned SDK), then read the last assistant message.
 *   `session.promptAsync` maps to synthetic steering and drops
 *   per-prompt model pinning.
 */
interface V1ClientFacade {
  session: {
    create: (call: V1FacadeCreateCall) => Promise<{ data?: { id?: string; parentID?: string | null } }>;
    delete: (call: V1FacadeIdCall) => Promise<V1FacadeErrorEnvelope>;
    abort: (call: V1FacadeIdCall) => Promise<V1FacadeErrorEnvelope>;
    get: (call: V1FacadeIdCall) => Promise<{ data?: { id?: string; parentID?: string | null } }>;
    messages: (call: V1FacadeMessagesCall) => Promise<{ data?: V1MessageView[] }>;
    prompt: (call: V1FacadePromptCall) => Promise<{ data?: V1MessageView }>;
    promptAsync: (call: V1FacadePromptCall) => Promise<V1FacadeErrorEnvelope>;
  };
  app: { log: (call: { body?: unknown }) => Promise<void> };
  config: { get: (call: unknown) => Promise<never> };
  tool: { list: (call: unknown) => Promise<{ data?: Array<{ id?: string; parameters?: unknown }> }> };
}

/**
 * Console fallback for supervisor log entries on a v2 host (FR-124): the
 * v2 `ctx.app` domain exposes only name/version/channel — no logging
 * API — so `createV2ClientFacade` routes the v1 `app.log` surface here.
 * Maps the entry's level onto the server process's stderr/stdout under
 * the entry's service tag, keeping FR-053's fire-and-forget contract:
 * never throws, never blocks, and an entry that cannot be extracted or
 * written degrades to the closest line rather than surfacing in a hook.
 * Deliberate I/O in the facade adapter: the console is the only channel
 * a v2 host guarantees, and FR-124's load-time degradation entries must
 * land somewhere a silent no-op would drop them.
 *
 * @param body The v1 log entry body (`PluginLogEntry`: service, level,
 *        message, extra?).
 */
function writeV2LogEntry(body: unknown): void {
  try {
    const entry = recordOrEmpty(body);
    (ownEntry(V2_LOG_WRITERS, entry.level) ?? writeV2LogInfo)(v2LogLine(entry));
  } catch {
    // Absorbed like a rejected POST (FR-053): logging never surfaces.
  }
}

/** The console line for one log entry: `[service] message extra`. Pure. */
const v2LogLine = (entry: Record<string, unknown>): string =>
  `[${isNonEmptyString(entry.service) ? entry.service : PLUGIN_ID}] ${v2LogMessage(entry)}${v2LogExtra(entry.extra)}`;

/** The entry's message; an entry without one prints as JSON, an empty one as a placeholder. Pure. */
const v2LogMessage = (entry: Record<string, unknown>): string =>
  typeof entry.message === 'string'
    ? entry.message
    : Object.keys(entry).length > 0
      ? JSON.stringify(entry)
      : '(no message)';

/** The entry's `extra` as a JSON suffix, or '' when absent. Pure. */
const v2LogExtra = (extra: unknown): string =>
  extra === undefined || extra === null ? '' : ` ${JSON.stringify(extra)}`;

/** Writes an info-level (or unknown-level) log line to stdout. */
const writeV2LogInfo = (line: string): void => console.log(line);

/** Console writers for the levels that do not go to stdout. */
const V2_LOG_WRITERS: Readonly<Record<string, (line: string) => void>> = {
  error: (line) => console.error(line),
  warn: (line) => console.warn(line),
};

/** The v1 session-info envelope for one v2 session info. Pure. */
const v1SessionInfoEnvelope = (info: {
  id: string;
  parentID?: string | null;
}): { data: { id?: string; parentID?: string | null } } => ({
  data: { id: info.id, ...definedField('parentID', info.parentID) },
});

/**
 * Whether a v1 prompt body's model pin names both ids as strings.
 * Pure.
 */
const isV1ModelPin = (model: unknown): model is { providerID: string; modelID: string } =>
  isPlainObject(model) && typeof model.providerID === 'string' && typeof model.modelID === 'string';

/**
 * The v2 Model.Ref for a v1 prompt body's model pin (and variant), or
 * null when the body pins none. Pure.
 */
const v2ModelRefFor = (
  body: V1FacadePromptCall['body']
): { providerID: string; id: string; variant?: string } | null => {
  const model = body?.model;
  return isV1ModelPin(model)
    ? { providerID: model.providerID, id: model.modelID, ...stringField('variant', body?.variant) }
    : null;
};

/** The last assistant view in a session's translated messages, if any. Pure. */
const lastAssistantView = (messages: V1MessageView[]): V1MessageView | undefined =>
  [...messages].reverse().find((message) => message.info.role === 'assistant');

/**
 * Builds the v1 `PluginInput.client` facade over the v2 `ctx` domains.
 * Private; see `V1ClientFacade` for the per-method degradations.
 */
function createV2ClientFacade(ctx: Plugin.Context): V1ClientFacade {
  const directory = ctx.location.directory;
  /** The session's last assistant message, as v1's synchronous prompt reply. */
  const readReply = async (sessionID: string): Promise<{ data?: V1MessageView }> => {
    const reply = lastAssistantView(translateV2Messages(await ctx.session.context({ sessionID }), sessionID));
    return reply === undefined ? {} : { data: reply };
  };
  const session = {
    create: async (call: V1FacadeCreateCall): Promise<{ data?: { id?: string; parentID?: string | null } }> => {
      const info = await ctx.session.create({
        ...definedField('title', call.body?.title),
        ...definedField('parentID', call.body?.parentID),
        // v1 created side sessions in the plugin's project directory
        // (`query.directory` was always `input.directory`); v2 keeps that
        // anchor via the create location.
        location: { directory: call.query?.directory ?? directory },
      });
      return v1SessionInfoEnvelope(info);
    },
    delete: async (call: V1FacadeIdCall): Promise<V1FacadeErrorEnvelope> => {
      try {
        await ctx.session.remove({ sessionID: call.path.id });
        return {};
      } catch (error) {
        // v1 SDK resolved API failures into the `.error` envelope; the
        // delete sites branch on it instead of catching.
        return { error: { message: errorText(error) } };
      }
    },
    abort: async (call: V1FacadeIdCall): Promise<V1FacadeErrorEnvelope> => {
      try {
        await ctx.session.interrupt({ sessionID: call.path.id });
        return {};
      } catch (error) {
        return { error: { message: errorText(error) } };
      }
    },
    get: async (call: V1FacadeIdCall): Promise<{ data?: { id?: string; parentID?: string | null } }> =>
      v1SessionInfoEnvelope(await ctx.session.get({ sessionID: call.path.id })),
    messages: async (call: V1FacadeMessagesCall): Promise<{ data?: V1MessageView[] }> => {
      const raw = await ctx.session.context({ sessionID: call.path.id });
      return { data: windowV2SessionMessages(raw, call.query?.limit, call.path.id) };
    },
    prompt: async (call: V1FacadePromptCall): Promise<{ data?: V1MessageView }> => {
      const sessionID = call.path.id;
      // v1 pinned the side-session model per prompt; v2 prompts carry no
      // model, so the pin moves to session model selection.
      const model = v2ModelRefFor(call.body);
      if (model !== null) {
        await ctx.session.switchModel({ sessionID, model });
      }
      const text = firstTextOfParts(call.body?.parts);
      if (text === null) {
        throw new Error('v2 prompt adapter: no text part in prompt body');
      }
      await ctx.session.prompt({ sessionID, text });
      // v1 resolved prompt() with the completed reply; v2 resolves at
      // admission, so wait for the turn to settle before reading it.
      await ctx.session.wait({ sessionID });
      return readReply(sessionID);
    },
    promptAsync: async (call: V1FacadePromptCall): Promise<V1FacadeErrorEnvelope> => {
      const text = firstTextOfParts(call.body?.parts);
      if (text === null) {
        return { error: { message: 'v2 steer adapter: no text part in prompt body' } };
      }
      try {
        // v1's async prompt steered the running turn; v2's synthetic
        // message with delivery "steer" is the same interrupt.
        await ctx.session.synthetic({ sessionID: call.path.id, text, delivery: 'steer' });
        return {};
      } catch (error) {
        return { error: { message: errorText(error) } };
      }
    },
  };
  return {
    session,
    app: {
      // v2 ctx.app has no logging API, so entries fall back to the
      // server process's console (see V1ClientFacade; FR-124).
      log: async (call: { body?: unknown }): Promise<void> => {
        writeV2LogEntry(call.body);
      },
    },
    config: {
      // Always rejects: no config domain on Plugin.Context. The call
      // site's fail-open path catches and degrades.
      get: async (_call: unknown): Promise<never> => {
        throw new Error('host config lookup is unavailable through the OpenCode v2 plugin context');
      },
    },
    tool: {
      list: async (_call: unknown): Promise<{ data?: Array<{ id?: string; parameters?: unknown }> }> => {
        const tools = await ctx.tool.list();
        return {
          data: tools.map((entry) => ({
            // v1 keyed tools by name; v2's registry id can differ from
            // the effective name the agent calls.
            id: entry.name,
            parameters: jsonSchemaLike(entry.input),
          })),
        };
      },
    },
  };
}

/** The v1 tool context type a console tool's `execute` receives. */
type V1ToolContext = Parameters<ToolDefinition['execute']>[1];

/**
 * Synthesizes the v1 ToolContext from v2's tool context: v2 drops
 * `directory`, `worktree`, `abort`, `metadata`, and `ask`, and the
 * console tools read only `sessionID`. Pure.
 */
const v1ToolContextFor = (
  context: { sessionID: string; messageID?: string; agent?: string; signal?: AbortSignal },
  directory: string
): V1ToolContext => ({
  sessionID: context.sessionID,
  messageID: stringOrEmpty(context.messageID),
  agent: stringOrEmpty(context.agent),
  directory,
  worktree: directory,
  abort: context.signal ?? new AbortController().signal,
  metadata: () => undefined,
  ask: async () => undefined,
});

/** Maps a v1 ToolResult onto v2's `{content, metadata}` result. Pure. */
const v2ToolResultFrom = (
  result: Awaited<ReturnType<ToolDefinition['execute']>>
): { content: string; metadata?: Record<string, unknown> } =>
  typeof result === 'string' ? { content: result } : { content: result.output, ...definedField('metadata', result.metadata) };

/**
 * Converts one v1 console tool definition into the v2 `editor.add`
 * shape. The zod args become a JSON schema (the one ValueSchema branch
 * the repair validator can also read); the execute adapter synthesizes
 * the v1 ToolContext — v2's context drops `directory`, `worktree`,
 * `abort`, `metadata`, and `ask`, and the console tools read only
 * `sessionID` — and maps the v1 ToolResult onto v2's
 * `{content, metadata}` result. Private.
 *
 * @param name The v1 tool-map key: the name the agent calls.
 * @param definition The v1 `tool()` definition from `hooks.tool`.
 * @param directory The plugin-instance directory (v1 passed the session
 *        directory; v2 exposes no per-session directory on the context).
 */
function v1ToolToV2Definition(
  name: string,
  definition: ToolDefinition,
  directory: string
): {
  name: string;
  description: string;
  input: Record<string, unknown>;
  execute: (
    args: unknown,
    context: { sessionID: string; messageID?: string; agent?: string; signal?: AbortSignal }
  ) => Promise<{ content: string; metadata?: Record<string, unknown> }>;
} {
  return {
    name,
    description: definition.description,
    // Fresh-literal spread: the zod-generated schema is a named
    // interface, which would not satisfy the JsonSchema index
    // signature without it.
    input: { ...tool.schema.toJSONSchema(tool.schema.object(definition.args)) } as Record<string, unknown>,
    execute: async (args, context) =>
      v2ToolResultFrom(
        await definition.execute(
          args as Parameters<typeof definition.execute>[0],
          v1ToolContextFor(context, directory)
        )
      ),
  };
}

/**
 * One v2 adapter wiring the setup's error boundaries reason about
 * (FR-124): the convenience features it carries, and — for the
 * tool-guard registration — the security guards that ride it. The
 * module constants below name each registration; `setup`'s boundary
 * helpers key their degradation records and log lines off them, so a
 * wiring's carrier set is declared once beside the wiring, not threaded
 * through call sites as strings.
 */
type V2WiringSpec = {
  /** Wiring identity used in degradation records and log lines. */
  readonly name: string;
  /** Convenience features this wiring carries (FR-124 fail-open set). */
  readonly convenience: readonly string[];
  /** Security guards this wiring carries; empty for convenience-only wirings. */
  readonly guards: readonly string[];
};

/**
 * The per-wiring fail-open registration helper `setup` creates
 * (FR-005, FR-124): one surface's wiring failure must not take the
 * others down, and the failure is recorded as a structured degradation.
 */
type V2Register = (
  spec: V2WiringSpec,
  wire: () => Promise<{ dispose: () => Promise<void> }>
) => Promise<void>;

/** Registration 1: bus events → the v1 `event` handler (audit steering, text tool-call recovery). */
const V2_BUS_SPEC: V2WiringSpec = {
  name: 'event.subscribe',
  convenience: ['audit steering', 'text tool-call recovery'],
  guards: [],
};

/**
 * Registration 2: `tool.execute.before` — v1's (input, output) pair
 * collapses into v2's single mutable event: arg repair writes flow back
 * through event.input, and the guard's deliberate block throw propagates
 * to v2 unchanged (spike 1.3). Carries all three security guards in full
 * mode; `setup` infers the mode from server()'s returned hook set before
 * recording, so repair-only mode never claims guards it stripped.
 */
const V2_BEFORE_SPEC: V2WiringSpec = {
  name: 'tool.execute.before',
  convenience: ['tool-argument repair'],
  guards: ['the tool guard', 'the external-access gate', 'the protected-state check'],
};

/** Registration 3: `tool.execute.after` — solved items, grant notes, task-result rewrites. */
const V2_AFTER_SPEC: V2WiringSpec = {
  name: 'tool.execute.after',
  convenience: ['solved-item capture', 'grant-note capture', 'subagent task-result rewrites'],
  guards: [],
};

/** Registration 4: the console tools (`report`, `recall`, `request_audit`) → editor transform. */
const V2_TOOLS_SPEC: V2WiringSpec = {
  name: 'tool.transform',
  convenience: ['the agent-console tools (report, recall, request_audit)'],
  guards: [],
};

/** Registration 5: agent/model standing + memo injection → session context hook (FR-016, FR-072). */
const V2_CONTEXT_SPEC: V2WiringSpec = {
  name: 'session.context',
  convenience: ['supervision memo delivery', 'agent/model capture'],
  guards: [],
};

/** Registration 6: goal capture + command-goal parsing → session prompt hook (FR-013, FR-072). */
const V2_PROMPT_SPEC: V2WiringSpec = {
  name: 'session.prompt',
  convenience: ['goal capture', 'command-goal parsing'],
  guards: [],
};

/** Every wiring, in registration order — the manifest a total setup failure records. */
const V2_ALL_WIRING_SPECS: readonly V2WiringSpec[] = [
  V2_BUS_SPEC,
  V2_BEFORE_SPEC,
  V2_AFTER_SPEC,
  V2_TOOLS_SPEC,
  V2_CONTEXT_SPEC,
  V2_PROMPT_SPEC,
];

/**
 * Wires registration 5: the session context hook (FR-016, FR-072; task
 * 2.4). The context event is the only v2 signal carrying the session's
 * resolved agent and model — the v1 chat.message input equivalent — so
 * both are recorded here in every mode, before the memo renders (fresh
 * standing on the first memo, matching v1's
 * chat.message-before-transform order). The prompt adapter passes no
 * agent/model and the shared handler only assigns when present, so a
 * context capture is never clobbered. Memo injection seeds a minimal
 * v1-shaped message view carrying the sessionID (the shared handler
 * derives it from the list), lets the handler append the memo message,
 * and pushes each appended entry into the request as an AI-SDK user
 * message. State is keyed by the event's sessionID (FR-132/design D4) —
 * never `ctx.location`, which is per-plugin instance.
 *
 * @param ctx The v2 plugin context (session domain registration).
 * @param register The fail-open registration helper.
 * @param logger The adapter logger (fail-open error reporting).
 * @param memoHandler The v1 messages-transform hook, when registered
 *        (absent in repair-only mode — standing capture still runs).
 * @param chatHandler The v1 chat.message hook; its presence keeps the
 *        registration alive even without the memo.
 */
async function registerContextStandingAndMemo(
  ctx: Plugin.Context,
  register: V2Register,
  logger: ReturnType<typeof createPluginLogger>,
  memoHandler: unknown,
  chatHandler: Hooks['chat.message']
): Promise<void> {
  if (typeof memoHandler !== 'function' && chatHandler === undefined) {
    return;
  }
  await register(V2_CONTEXT_SPEC, () =>
    ctx.session.hook('context', (event) => handleV2ContextEvent(event, memoHandler, logger))
  );
}

/** One AI-SDK user message the memo injection appends to a v2 request. */
type V2MemoMessage = { role: 'user'; content: Array<{ type: 'text'; text: string }> };

/** The v1-shaped message view the memo handler reads and appends to. */
type V2MemoView = Array<{ info?: { sessionID?: string }; parts?: Array<{ type?: string; text?: string }> }>;

/**
 * Handles one v2 context event (registration 5): records the standing
 * in every mode, then — when the memo handler is registered — appends
 * the memo messages to the request. Fails open with a log line.
 */
async function handleV2ContextEvent(
  event: { sessionID: string; messages: { push(...items: V2MemoMessage[]): number } },
  memoHandler: unknown,
  logger: PluginLogger
): Promise<void> {
  try {
    recordV2Standing(event);
    if (typeof memoHandler === 'function') {
      event.messages.push(...(await v2MemoMessages(memoHandler as MessagesTransformHandler, event.sessionID)));
    }
  } catch (error) {
    logger.error(`v2 adapter: session.context hook failed open: ${errorText(error)}`);
  }
}

/**
 * Records the agent and model one context event carries on its
 * session's state — never for the plugin's own side sessions. Only the
 * fields present are assigned (`v2ContextToStanding` omits absent
 * ones), so an earlier capture is never clobbered with empties.
 */
function recordV2Standing(event: unknown): void {
  const standing = v2ContextToStanding(event);
  if (standing === null || isAuditorSessionId(standing.sessionID)) {
    return;
  }
  const { sessionID, ...fields } = standing;
  Object.assign(sessionState.get(sessionID), fields);
}

/**
 * Runs the v1 memo handler over a view seeded with the session ID (the
 * shared handler derives it from the list) and returns each appended
 * entry's text as an AI-SDK user message.
 */
async function v2MemoMessages(memoHandler: MessagesTransformHandler, sessionID: string): Promise<V2MemoMessage[]> {
  const view: V2MemoView = [{ info: { sessionID } }];
  const before = view.length;
  await memoHandler(undefined, { messages: view });
  return view
    .slice(before)
    .map(memoEntryText)
    .filter(isNonEmptyString)
    .map((text) => ({ role: 'user', content: [{ type: 'text', text }] }));
}

/** The text of an appended memo entry's first text part, if any. Pure. */
const memoEntryText = (entry: V2MemoView[number]): string | undefined =>
  entry.parts?.find((part) => part?.type === 'text')?.text;

/**
 * Wires registration 6: the session prompt hook (FR-013, FR-072; task
 * 2.4) — the v1 `chat.message` equivalent. The v2 host fires this hook
 * from its prompt-prepare path for user prompts only; the plugin's own
 * steers enter through the synthetic admission path and never reach it,
 * so no synthetic marker is needed. The event carries no agent or model
 * (they ride the context hook), and v2 exposes no command-execution
 * signal, so a leading `/` in the text stands in for the v1
 * `command.execute.before` input and fans out first — v1's order, where
 * the command hook fires before the command's prompt reaches
 * chat.message. Keyed by the event's sessionID (FR-132/design D4).
 *
 * @param ctx The v2 plugin context (session domain registration).
 * @param register The fail-open registration helper.
 * @param logger The adapter logger (fail-open error reporting).
 * @param chatHandler The v1 chat.message hook (goal capture).
 * @param commandHandler The v1 command.execute.before hook (command
 *        scoping).
 */
async function registerPromptGoalCapture(
  ctx: Plugin.Context,
  register: V2Register,
  logger: ReturnType<typeof createPluginLogger>,
  chatHandler: Hooks['chat.message'],
  commandHandler: Hooks['command.execute.before']
): Promise<void> {
  if (chatHandler === undefined && commandHandler === undefined) {
    return;
  }
  await register(V2_PROMPT_SPEC, () =>
    ctx.session.hook('prompt', (event) => handleV2PromptEvent(event, chatHandler, commandHandler, logger))
  );
}

/** Handles one v2 prompt event (registration 6). Fails open with a log line. */
async function handleV2PromptEvent(
  event: unknown,
  chatHandler: Hooks['chat.message'],
  commandHandler: Hooks['command.execute.before'],
  logger: PluginLogger
): Promise<void> {
  try {
    const dispatch = v2PromptToV1Calls(event);
    if (dispatch !== null) {
      await dispatchV2Prompt(dispatch, chatHandler, commandHandler);
    }
  } catch (error) {
    logger.error(`v2 adapter: session.prompt hook failed open: ${errorText(error)}`);
  }
}

/**
 * Fans one prompt out to the v1 hooks: the command hook first, then
 * chat.message — v1's order.
 */
async function dispatchV2Prompt(
  dispatch: V2PromptDispatch,
  chatHandler: Hooks['chat.message'],
  commandHandler: Hooks['command.execute.before']
): Promise<void> {
  if (dispatch.command !== null && commandHandler !== undefined) {
    await commandHandler(dispatch.command, { parts: [] });
  }
  await chatHandler?.(dispatch.chat.input, dispatch.chat.output);
}

/**
 * One v2 load's adapter state (FR-124): the logger (the console
 * fallback until the facade exists, then the facade logger), the
 * retained registrations the cleanup disposes, and the controller that
 * stops the event pump.
 */
interface V2Load {
  logger: PluginLogger;
  readonly registrations: Array<{ dispose: () => Promise<void> }>;
  readonly controller: AbortController;
}

/** One registration attempt: resolves to the registration to retain. */
type V2Wire = () => Promise<{ dispose: () => Promise<void> }>;

/**
 * Bootstrap logger: until the facade exists, log lines go straight to
 * the console fallback — v2 ctx.app carries no logging API at all, so
 * a pre-facade failure has no other channel (FR-124 load-time entry).
 */
const V2_CONSOLE_LOGGER: PluginLogger = {
  info: (message, extra) => writeV2LogEntry({ service: PLUGIN_ID, level: 'info', message, extra }),
  warn: (message, extra) => writeV2LogEntry({ service: PLUGIN_ID, level: 'warn', message, extra }),
  error: (message, extra) => writeV2LogEntry({ service: PLUGIN_ID, level: 'error', message, extra }),
};

/** A degradation reason cut to 300 characters for records and log lines. Pure. */
const briefReason = (reason: string): string => (reason.length > 300 ? `${reason.slice(0, 297)}...` : reason);

/**
 * Records one degraded wiring (FR-124): an eviction-protected system
 * report record per inactive guard, an ordinary record for the
 * disabled convenience features, and a log line for each. Storage is
 * the durable carrier — seeded into every supervised session's report
 * set by `sessionState.get` — the log line is the load-time entry,
 * and the memo repeats the records; no carrier depends on another.
 */
function recordWiringDegradation(load: V2Load, spec: V2WiringSpec, reason: string): void {
  const brief = briefReason(reason);
  const addedAt = new Date().toISOString();
  for (const guard of spec.guards) {
    v2DegradationRecords.push({
      kind: 'blocker',
      text: `supervisor: ${guard} is inactive in this session (${spec.name} wiring unavailable: ${brief})`,
      addedAt,
      system: true,
    });
    load.logger.error(`v2 adapter: ${spec.name} wiring failed — ${guard} inactive: ${brief}`);
  }
  if (spec.convenience.length > 0) {
    v2DegradationRecords.push({
      kind: 'deviation',
      text: `supervisor: ${spec.convenience.join(', ')} disabled in this session (${spec.name} wiring unavailable: ${brief})`,
      addedAt,
    });
    load.logger.warn(`v2 adapter: ${spec.name} wiring failed — ${spec.convenience.join(', ')} disabled: ${brief}`);
  }
}

/**
 * Registers one convenience wiring (FR-124 fail-open): a failure
 * disables only the features that wiring carries; the others proceed
 * (FR-005).
 */
async function registerConvenience(load: V2Load, spec: V2WiringSpec, wire: V2Wire): Promise<void> {
  try {
    load.registrations.push(await wire());
  } catch (error) {
    recordWiringDegradation(load, spec, errorText(error));
  }
}

/**
 * Registers the security wiring (FR-124): attempts every registration
 * path in order and keeps the first that succeeds — a path's failure
 * is not a guard going dark. Only when every path fails does it
 * record each inactive guard and the repair deviation. The SDK pins
 * exactly one blocking path today (`ctx.tool.hook('execute.before')`);
 * the list is where further paths slot in if the SDK grows them.
 */
async function registerSecurity(load: V2Load, spec: V2WiringSpec, paths: V2Wire[]): Promise<void> {
  for (const attempt of paths) {
    try {
      load.registrations.push(await attempt());
      return;
    } catch (error) {
      load.logger.warn(`v2 adapter: ${spec.name} registration path failed: ${errorText(error)}`);
    }
  }
  recordWiringDegradation(load, spec, 'no registration path succeeded on this host');
}

/**
 * Facade + server boundary (FR-124): builds the v1 client facade and
 * runs `server()` over it. A host with absent or mismatched domains
 * must still get a resolving setup. The mode is unknowable here, so a
 * failure records the full manifest, guards included — under-recording
 * would tell the engineer a live guard is watching when nothing
 * registered.
 *
 * @returns The v1 hooks, or null when the facade or server failed.
 */
async function startV2Server(ctx: Plugin.Context, load: V2Load): Promise<Hooks | null> {
  try {
    const facade = createV2ClientFacade(ctx);
    // The facade's app.log writes through writeV2LogEntry, so from here
    // every adapter- and server-level log line lands on the console.
    load.logger = createPluginLogger(facade as unknown as PluginInput['client']);
    // One documented cast: the facade mirrors the v1 client call sites
    // (see V1ClientFacade); the v1 SDK's static types govern the call
    // sites inside server(), and the v2 CI leg exercises the bridge.
    const input = {
      client: facade,
      directory: ctx.location.directory,
      // v2 exposes no per-worktree location (Location.Info carries only
      // the directory), so the external-access root set collapses to the
      // one root.
      worktree: ctx.location.directory,
    } as unknown as PluginInput;
    return await server(input, ctx.options);
  } catch (error) {
    for (const spec of V2_ALL_WIRING_SPECS) {
      recordWiringDegradation(load, spec, errorText(error));
    }
    return null;
  }
}

/**
 * Wires registration 1: bus events → the v1 `event` handler. Dispatch
 * stays detached per event, preserving v1's fire-and-forget
 * concurrency: a slow audit never stalls the pump. A subscribe failure
 * degrades the convenience features the bus carries with a record, not
 * a silent log line (FR-124).
 */
function wireV2EventBus(ctx: Plugin.Context, load: V2Load, eventHandler: Hooks['event']): void {
  if (eventHandler === undefined) {
    return;
  }
  try {
    void pumpV2Events(ctx.event.subscribe({ signal: load.controller.signal }), load, eventHandler);
  } catch (error) {
    recordWiringDegradation(load, V2_BUS_SPEC, errorText(error));
  }
}

/** Pumps the v2 event stream into the v1 handler until it ends or fails. */
async function pumpV2Events(
  stream: AsyncIterable<unknown>,
  load: V2Load,
  eventHandler: NonNullable<Hooks['event']>
): Promise<void> {
  try {
    for await (const v2Event of stream) {
      dispatchV2Event(v2Event, eventHandler);
    }
  } catch (error) {
    reportV2PumpFailure(load, error);
  }
}

/** Dispatches one v2 event, detached, when it has a v1 counterpart. */
function dispatchV2Event(v2Event: unknown, eventHandler: NonNullable<Hooks['event']>): void {
  const v1Event = v2EventToV1Event(v2Event);
  if (v1Event !== null) {
    void eventHandler({ event: v1Event as unknown as V1Event });
  }
}

/** Logs a pump failure, unless the cleanup's abort ended the stream. */
function reportV2PumpFailure(load: V2Load, error: unknown): void {
  if (!load.controller.signal.aborted) {
    load.logger.error(`v2 adapter: event subscription failed open: ${errorText(error)}`);
  }
}

/**
 * Wires registration 2: `tool.execute.before`. server() deletes
 * hooks.event in repair-only mode, so `hooks.event` present ⇔ full
 * mode ⇔ the guards ride this registration. Repair-only carries the
 * arg-repair convenience alone, so its wiring failure records only
 * that — never a notice claiming guards server() already stripped.
 */
async function wireV2ToolBefore(ctx: Plugin.Context, load: V2Load, hooks: Hooks): Promise<void> {
  const beforeHandler = hooks['tool.execute.before'];
  if (beforeHandler === undefined) {
    return;
  }
  const spec: V2WiringSpec = hooks.event !== undefined ? V2_BEFORE_SPEC : { ...V2_BEFORE_SPEC, guards: [] };
  await registerSecurity(load, spec, [
    () => ctx.tool.hook('execute.before', (event) => runV2BeforeHook(event, beforeHandler)),
  ]);
}

/**
 * v1's (input, output) pair collapses into v2's single mutable event:
 * arg repair writes flow back through event.input, and the guard's
 * deliberate block throw propagates to v2 unchanged (spike 1.3).
 * FR-124 fail-closed: there is no catch — a registered check that
 * throws blocks the call.
 */
async function runV2BeforeHook(
  event: { tool: string; sessionID: string; id: string; input: unknown },
  beforeHandler: NonNullable<Hooks['tool.execute.before']>
): Promise<void> {
  const output = { args: event.input };
  await beforeHandler({ tool: event.tool, sessionID: event.sessionID, callID: event.id }, output);
  event.input = output.args;
}

/** The slice of a v2 `execute.after` event the after-hook adapter reads and writes. */
type V2ToolAfterEvent = {
  tool: string;
  sessionID: string;
  id: string;
  input: unknown;
  status: string;
  result?: unknown;
};

/** Wires registration 3: `tool.execute.after`. */
async function wireV2ToolAfter(
  ctx: Plugin.Context,
  load: V2Load,
  afterHandler: Hooks['tool.execute.after']
): Promise<void> {
  if (afterHandler === undefined) {
    return;
  }
  await registerConvenience(load, V2_AFTER_SPEC, () =>
    ctx.tool.hook('execute.after', (event) => runV2AfterHook(event, afterHandler))
  );
}

/**
 * Flattens v2's nested result for the v1 after-hook, then writes a
 * changed output string back into event.result.content so grant notes
 * and subagent task-result rewrites still reach the model.
 */
async function runV2AfterHook(
  event: V2ToolAfterEvent,
  afterHandler: NonNullable<Hooks['tool.execute.after']>
): Promise<void> {
  const result = completedV2Result(event);
  const record = { title: '', output: v2ToolResultOutput(result), metadata: recordOrEmpty(result).metadata };
  const before = record.output;
  await afterHandler({ tool: event.tool, sessionID: event.sessionID, callID: event.id, args: event.input }, record);
  if (record.output !== before) {
    rewriteV2Result(event, result, record.output);
  }
}

/** The result of a completed call; undefined for a failed one. Pure. */
const completedV2Result = (event: V2ToolAfterEvent): unknown =>
  event.status === 'completed' ? event.result : undefined;

/** Writes rewritten output into a completed call's result content. */
function rewriteV2Result(event: V2ToolAfterEvent, result: unknown, output: string): void {
  if (event.status === 'completed') {
    event.result = { ...recordOrEmpty(result), content: output };
  }
}

/**
 * Wires registration 4: the console tools → editor transform. The
 * callback must be synchronous.
 */
async function wireV2ConsoleTools(ctx: Plugin.Context, load: V2Load, toolMap: Hooks['tool']): Promise<void> {
  if (toolMap === undefined) {
    return;
  }
  await registerConvenience(load, V2_TOOLS_SPEC, () =>
    ctx.tool.transform((editor) => addV2ConsoleTools(editor, toolMap, ctx.location.directory, load.logger))
  );
}

/**
 * Adds each console tool to the editor; one bad tool registration must
 * not take the rest down (one-bad-file rule).
 */
function addV2ConsoleTools(
  editor: { add: (definition: ReturnType<typeof v1ToolToV2Definition>) => unknown },
  toolMap: NonNullable<Hooks['tool']>,
  directory: string,
  logger: PluginLogger
): void {
  for (const [name, definition] of Object.entries(toolMap)) {
    try {
      editor.add(v1ToolToV2Definition(name, definition, directory));
    } catch (error) {
      logger.error(`v2 adapter: console tool '${name}' registration failed open: ${errorText(error)}`);
    }
  }
}

/** Runs one unload step best-effort (FR-005): a failure is absorbed. */
async function settleQuietly(step: () => Promise<unknown> | undefined): Promise<void> {
  try {
    await step();
  } catch {
    // Unload-time best effort (FR-005).
  }
}

/**
 * The load's cleanup: stops the pump first so no handler dispatch
 * races disposal, ends the load's degradation registry with the load
 * (FR-124) — the records describe this load's wiring, so they must not
 * outlive it: a session initialized after the unload (a reload without
 * the plugin, or another plugin load sharing the process, as bun
 * test's single-process runner does across test files) would
 * otherwise seed notices from a load it never belonged to — then
 * disposes every retained registration and runs the v1 `dispose` hook.
 */
async function disposeV2Load(load: V2Load, hooks: Hooks): Promise<void> {
  load.controller.abort();
  v2DegradationRecords.length = 0;
  for (const registration of load.registrations) {
    await settleQuietly(() => registration.dispose());
  }
  await settleQuietly(() => hooks.dispose?.());
}

/**
 * Whether `setup(ctx)` is running on a real OpenCode v2 host (FR-134,
 * design Decision 1): `ctx` is a non-null object, `ctx.location` is a
 * non-null object whose `directory` is a string, and `ctx.app` is
 * present. The two identity legs were probed on the real hosts: the
 * 2.7.0 setup ctx carries both (and no `client` — the facade exists
 * because v2 exposes no v1-style client, so `client` cannot gate),
 * while the 1.19.0 terminal ctx carries neither, which is what
 * distinguishes it. The registration domains (`ctx.event.subscribe`,
 * `ctx.tool.hook`, `ctx.tool.transform`, `ctx.session.hook`)
 * deliberately stay outside the gate: on a verified host a missing or
 * throwing domain is a per-wire failure handled by the FR-124
 * boundaries, so FR-136 reporting is preserved. The reads are
 * exception-safe — a throwing getter, null, or primitive reads as
 * not-v2, so no exception escapes `setup()` on the unverified path.
 * Pure.
 *
 * @param ctx The value a host passed to `setup()` — any shape.
 * @returns True only when the v2 identity domains are well-formed.
 */
export function isV2Context(ctx: unknown): boolean {
  // Single exit on purpose (FR-134): Gaze's contract-coverage join
  // resolves type-based assertion mappings to a function's FIRST
  // effect of each type, so a multi-return predicate can never
  // assert more than its first return. One return statement makes
  // the decision table below the function's whole contract.
  let verified = false;
  try {
    if (isObjectLike(ctx)) {
      const location = ctx.location;
      if (isObjectLike(location) && typeof location.directory === 'string') {
        const app = ctx.app;
        verified = app !== undefined && app !== null;
      }
    }
  } catch {
    verified = false;
  }
  return verified;
}

/**
 * OpenCode v2 entry (FR-124, design D1): the v2 host calls `setup(ctx)`
 * instead of `server()`. The adapter builds a v1-shaped `PluginInput`
 * facade over the `ctx` domains, reuses `server()` unchanged, and maps
 * the returned v1 hooks onto v2 registrations: `event` →
 * `ctx.event.subscribe`, `tool.execute.before`/`after` →
 * `ctx.tool.hook`, the `tool` map → `ctx.tool.transform`, the messages
 * transform and the agent/model standing capture →
 * `ctx.session.hook("context")`, and goal capture with command-goal
 * parsing → `ctx.session.hook("prompt")`. The returned cleanup aborts
 * the event pump, disposes every retained registration, and runs the v1
 * `dispose` hook. Per FR-132 (design D4), per-session data rides
 * session events — never `ctx.location`, which is per-plugin instance.
 *
 * FR-134 (design Decision 1): before any of that runs, the host is
 * verified (see `isV2Context`). A caller that is not a real v2 host
 * gets an immediate no-op — the v1 terminal app calls `setup()` too,
 * with a ctx carrying neither `location` nor `app`, and wiring that
 * as v2 logged false 'v2 adapter:' failures over a working v1 load
 * (FR-133). Not-v2 means: no ctx domain is wired, nothing is logged,
 * `hostRuntime` is untouched, and no degradation record is created.
 *
 * Error boundaries (FR-124, task 2.5): every registration is wrapped so
 * a wiring failure never interrupts the supervised session. A
 * convenience wiring that fails disables only the features it carries —
 * logged, and recorded as an agent-console report record so the
 * degradation reaches the engineer through the memo and console, never
 * the log alone. The security wiring (registration 2 carries the tool
 * guard, the external-access gate, and the protected-state check)
 * attempts every registration path before declaring a guard inactive,
 * then records each inactive guard in an eviction-protected system
 * report record plus a load-time log entry. A registered security
 * check that throws still fails closed: `runV2BeforeHook` has no
 * catch, so deliberate blocks — and unexpected failures — propagate to
 * the v2 host. A total facade/server failure records the full wiring
 * manifest and still resolves: setup itself must never interrupt the
 * session either.
 */
const setup = async (ctx: Plugin.Context): Promise<Plugin.Cleanup> => {
  // FR-134 (design Decision 1): verify the host before touching any
  // state — a v1 host calls `setup()` too, and its ctx fails the v2
  // identity checks. Not-v2 is an immediate no-op: no `ctx` domain is
  // wired, no log is written, the degradation registry stays as it
  // was, and `hostRuntime` keeps its current value. The registration
  // domains stay outside the gate (see `isV2Context`): a verified
  // host with a missing or throwing domain must still wire the rest
  // and report under FR-136, never no-op.
  if (!isV2Context(ctx)) {
    return async () => {};
  }
  // Per-load degradation state (FR-124): reset first, so a reload that
  // registers everything never reseeds a previous load's notices.
  v2DegradationRecords.length = 0;
  const load: V2Load = { logger: V2_CONSOLE_LOGGER, registrations: [], controller: new AbortController() };
  const hooks = await startV2Server(ctx, load);
  // Mark the host AFTER the delegated server() call (fix-loop
  // iteration 3): startV2Server runs server(), whose first statement
  // resets hostRuntime to 'v1' — assigning before it clobbered the
  // marker, and the deferred reads (the identity line and the
  // derived-lookup warning fire on the first hook, after setup
  // returns) saw 'v1' on both hosts, leaving the v2 wording
  // unreachable.
  hostRuntime = 'v2';
  if (hooks === null) {
    return async () => {};
  }

  // 1. Bus events → v1 `event` handler.
  wireV2EventBus(ctx, load, hooks.event);
  // 2. tool.execute.before — the security wiring.
  await wireV2ToolBefore(ctx, load, hooks);
  // 3. tool.execute.after.
  await wireV2ToolAfter(ctx, load, hooks['tool.execute.after']);
  // 4. Console tools → editor transform.
  await wireV2ConsoleTools(ctx, load, hooks.tool);

  const register: V2Register = (spec, wire) => registerConvenience(load, spec, wire);
  const chatHandler = hooks['chat.message'];
  // 5. Agent/model standing + memo injection → session context hook
  //    (FR-016, FR-072; task 2.4): registerContextStandingAndMemo.
  const memoHandler = (hooks as Record<string, unknown>)[MESSAGES_TRANSFORM_HOOK];
  await registerContextStandingAndMemo(ctx, register, load.logger, memoHandler, chatHandler);
  // 6. Goal capture + command-goal parsing → session prompt hook
  //    (FR-013, FR-072; task 2.4): registerPromptGoalCapture.
  await registerPromptGoalCapture(ctx, register, load.logger, chatHandler, hooks['command.execute.before']);

  return () => disposeV2Load(load, hooks);
};

/**
 * OpenCode plugin module, dual-runtime shape (FR-124, design D1): the
 * default export spreads the v2 `Plugin.define` fields beside `server`,
 * so one artifact serves both hosts — the v1 loader (>=1.18.29) reads
 * `id` and calls `server()`, the v2 loader calls `setup(ctx)`.
 * `Plugin.define` is the identity function at runtime, so the spread is
 * a shape contract, not a behavior change: v1 ignores `setup`, v2
 * ignores `server`. The id stays `PLUGIN_ID` — the same literal as the
 * session-config key and log service tag — so a user discovering the
 * registered plugin id can use it as the session-config key (review
 * finding #5) and the three can never drift apart (review finding #9).
 */
export const plugin = { ...Plugin.define({ id: PLUGIN_ID, setup }), server } satisfies PluginModule;

export default plugin;
