/**
 * v2 adapter tests (task 2.4, FR-132): on the v2 host, per-session data
 * — goal, agent, command, parentID — is sourced from session events
 * (prompt, context, and bus events), never from `ctx.location`, which is
 * per-plugin instance (design D4). Pure adapters are unit-tested, then a
 * minimal mock v2 context drives `setup` end to end.
 *
 * Task 2.5 (FR-124): the mock context takes fault injections, and the
 * tests below drive the error boundaries — a refused security wiring
 * records protected inactive-guard notices, a missing convenience domain
 * records a deviation without faking a guard notice, a total server
 * failure records the full manifest and still resolves, a registered
 * check fails closed, and an agent-report flood never evicts the
 * protected notices.
 *
 * fix-false-v2-errors-in-v1-terminal-app task 2.1 (FR-133, FR-134): a
 * v1 terminal host calls `setup()` too — the probed 1.19.0 terminal ctx
 * carries nine reduced domains and neither v2 identity domain — so the
 * tests at the bottom pin the no-op: no `v2 adapter:` line, no
 * registration attempt, no degradation record, and nothing escaping a
 * hostile ctx.
 *
 * Task 2.2 (FR-135): the no-op must leave `server()` free to register
 * the full v1 surface, and the host-runtime marker must stay `v1`
 * however often `setup()` runs — observed through the missing-auditor
 * identity wording, the marker's only read.
 *
 * Task 2.3 (FR-137): the quiet no-op must not quietly weaken the v1
 * load. After a simulated terminal `setup()` call, `server()` still
 * blocks reward hacking, uncovered external writes, and touches of
 * engineer-authored state, and `repair-only` mode still repairs
 * malformed tool arguments with every guard check skipped.
 *
 * Task 2.4 of the same change (FR-135): a terminal app and a server
 * may share one module instance, so the integration test drives both
 * entry orders on it — `setup()` with a non-v2 ctx then `server()`,
 * and the reverse. Each order must keep hostRuntime v1 (observed
 * through the missing-auditor identity wording, after server() pinned
 * it), seed no degradation record into a fresh session, and leave the
 * v1 registration supervising; the reverse order re-observes the
 * marker after the no-op, so a no-op that flips it fails.
 *
 * Task 3.1 of the same change (FR-136): the pre-wiring gate must not
 * swallow real v2 failures. A verified host that never offered the
 * tool registration domain still wires the rest and reports per wire
 * — every convenience logs `wiring failed — … disabled` with an
 * evictable deviation record, the guards riding `tool.execute.before`
 * log `wiring failed — <guard> inactive` and seed eviction-protected
 * blocker records (FR-124), and the untouched domains keep
 * supervising.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Hooks, PluginInput, PluginOptions } from '@opencode-ai/plugin';
import plugin, {
  configPathState,
  isV2Context,
  logIdentityState,
  sessionState,
  sharedSupervisorState,
  translateV2Messages,
  v2ContextToStanding,
  v2EventToV1Event,
  v2PromptToV1Calls,
  windowV2SessionMessages,
} from '../index.ts';
import { completedReasoningPart, silentClientSurface, withCleanSupervisorEnv } from './mocks.ts';

// ── Pure adapters ────────────────────────────────────────────────────

test('v2PromptToV1Calls adapts a plain prompt into a chat.message pair (FR-132)', () => {
  const dispatch = v2PromptToV1Calls({
    sessionID: 's-1',
    messageID: 'm-1',
    prompt: { text: 'Fix the login bug' },
    delivery: 'steer',
  });
  assert.notEqual(dispatch, null);
  assert.equal(dispatch!.command, null);
  assert.equal(dispatch!.chat.input.sessionID, 's-1');
  // The prompt event carries no agent or model — standing rides the
  // context hook, and the shared handler's conditional captures skip.
  assert.equal(dispatch!.chat.input.agent, undefined);
  assert.equal(dispatch!.chat.input.model, undefined);
  assert.equal(dispatch!.chat.output.message.role, 'user');
  assert.deepEqual(dispatch!.chat.output.parts, [{ type: 'text', text: 'Fix the login bug' }]);
});

test('v2PromptToV1Calls parses a leading slash prompt as the task command (FR-072)', () => {
  const dispatch = v2PromptToV1Calls({ sessionID: 's-1', prompt: { text: '/review fix the auth flow' } });
  assert.notEqual(dispatch, null);
  assert.deepEqual(dispatch!.command, { command: 'review', sessionID: 's-1', arguments: '' });
  // The full text still reaches chat.message — v1 parity, where the
  // command's prompt is also the user message.
  assert.deepEqual(dispatch!.chat.output.parts, [{ type: 'text', text: '/review fix the auth flow' }]);
});

test('v2PromptToV1Calls ignores non-leading and bare slashes', () => {
  const prose = v2PromptToV1Calls({ sessionID: 's-1', prompt: { text: 'run /review now' } });
  assert.equal(prose!.command, null);
  const bare = v2PromptToV1Calls({ sessionID: 's-1', prompt: { text: '/' } });
  assert.equal(bare!.command, null);
});

test('v2PromptToV1Calls returns null on odd payloads (FR-005)', () => {
  assert.equal(v2PromptToV1Calls(null), null);
  assert.equal(v2PromptToV1Calls({ prompt: { text: 'x' } }), null);
  assert.equal(v2PromptToV1Calls({ sessionID: '', prompt: { text: 'x' } }), null);
  assert.equal(v2PromptToV1Calls({ sessionID: 's-1', prompt: 'text' }), null);
  assert.equal(v2PromptToV1Calls({ sessionID: 's-1', prompt: {} }), null);
});

test('v2ContextToStanding maps the v2 model ref onto the v1 model identity', () => {
  const standing = v2ContextToStanding({
    sessionID: 's-1',
    agent: 'build',
    model: { providerID: 'anthropic', id: 'claude-sonnet-4-5-20250929', variant: 'default' },
  });
  assert.deepEqual(standing, {
    sessionID: 's-1',
    agent: 'build',
    modelIdentity: { providerID: 'anthropic', modelID: 'claude-sonnet-4-5-20250929' },
  });
});

test('v2ContextToStanding keeps absent standing absent rather than clobbering', () => {
  assert.deepEqual(v2ContextToStanding({ sessionID: 's-1' }), { sessionID: 's-1' });
  assert.deepEqual(v2ContextToStanding({ sessionID: 's-1', agent: '' }), { sessionID: 's-1' });
  assert.deepEqual(v2ContextToStanding({ sessionID: 's-1', model: { providerID: 'p' } }), { sessionID: 's-1' });
  assert.equal(v2ContextToStanding(null), null);
  assert.equal(v2ContextToStanding({ agent: 'build' }), null);
});

test('v2EventToV1Event carries parentID from session.created (FR-132)', () => {
  const child = v2EventToV1Event({ type: 'session.created', data: { sessionID: 's-1', parentID: 'root-1' } });
  assert.equal(child!.type, 'session.created');
  assert.equal(child!.properties.info.parentID, 'root-1');
  const root = v2EventToV1Event({ type: 'session.created', data: { sessionID: 's-2' } });
  assert.equal('parentID' in root!.properties.info, false);
});

test('v2EventToV1Event maps a completed turn to the v1 idle event (FR-128)', () => {
  // The v2 bus ends a run-mode turn with session.execution.succeeded;
  // the bus session.idle never fires before the host shuts down, so the
  // completed-turn event must carry the idle semantics (text tool-call
  // recovery).
  const done = v2EventToV1Event({ type: 'session.execution.succeeded', data: { sessionID: 's-3' } });
  assert.equal(done!.type, 'session.idle');
  assert.equal(done!.properties.sessionID, 's-3');
  // Guard: an event without a sessionID is dropped, not guessed at.
  assert.equal(v2EventToV1Event({ type: 'session.execution.succeeded', data: {} }), null);
});

test('translateV2Messages drops v2 turn-boundary markers (FR-128)', () => {
  // v2's context stream ends each completed turn with an
  // `{type: 'idle', outcome}` marker; the last REAL message must stay
  // last, or the last-turn assessments (text tool-call recovery) read a
  // marker with role 'idle' and silently bail.
  const views = translateV2Messages(
    [
      { id: 'm-1', type: 'user', text: 'check the environment' },
      { id: 'm-2', type: 'assistant', model: { id: 'mock-model', providerID: 'mockllm' }, content: [{ type: 'text', text: 'done' }] },
      { id: 'm-3', type: 'idle', outcome: 'succeeded' },
    ],
    's-1'
  );
  assert.equal(views.length, 2);
  assert.equal(views[0].info.role, 'user');
  assert.equal(views[1].info.role, 'assistant');
  assert.equal(views[1].info.modelID, 'mock-model');
  assert.equal(views[1].parts[0].type, 'text');
});

test('windowV2SessionMessages windows after the marker filter (FR-095, review round 2)', () => {
  // v1's limit N meant the LAST N REAL messages: a marker never counts
  // toward the window, or a trailing marker would shrink it below N.
  const raw = [
    { id: 'm-1', type: 'user', text: 'check the environment' },
    { id: 'm-2', type: 'idle', outcome: 'succeeded' },
    { id: 'm-3', type: 'assistant', model: { id: 'mock-model', providerID: 'mockllm' }, content: [{ type: 'text', text: 'done' }] },
    { id: 'm-4', type: 'idle', outcome: 'succeeded' },
  ];
  const one = windowV2SessionMessages(raw, 1, 's-1');
  assert.equal(one.length, 1);
  assert.equal(one[0].info.role, 'assistant');
  assert.equal(one[0].info.modelID, 'mock-model');
  // limit 0 means none: slice(-0) would be the whole list — the exact
  // inversion src/plugin-injected.ts's takeMostRecent guard documents.
  assert.deepEqual(windowV2SessionMessages(raw, 0, 's-1'), []);
  // No limit means every real message, in order.
  const all = windowV2SessionMessages(raw, undefined, 's-1');
  assert.equal(all.length, 2);
  assert.equal(all[0].info.role, 'user');
  assert.equal(all[1].info.role, 'assistant');
  // Non-array input degrades to empty, as translateV2Messages does.
  assert.deepEqual(windowV2SessionMessages(null, 1, 's-1'), []);
});

// ── Wiring: session events source every per-session field (FR-132) ──

type HookHandler = (event: Record<string, unknown>) => Promise<void> | void;

/** Yields to the detached event pump until `predicate` holds (bounded). */
const settle = async (predicate?: () => boolean): Promise<void> => {
  for (let i = 0; i < 50 && (predicate === undefined || !predicate()); i += 1) {
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
};

/**
 * Fault-injection options (task 2.5, FR-124): each option breaks one v2
 * surface the adapter's error boundaries must survive.
 */
type V2Faults = {
  /**
   * ctx registration domains to omit entirely ('event', 'tool') — the
   * host never offered them. An identity domain ('location', 'app')
   * can no longer force a wiring failure here: FR-134 verifies those
   * first, so dropping one turns `setup` into the no-op instead.
   */
  readonly drop?: readonly string[];
  /** tool.hook names whose registration throws — the host refused them. */
  readonly failToolHooks?: readonly string[];
  /**
   * Replaces ctx.options with a throwing getter: the host still verifies
   * as v2 (FR-134 never reads options), but the facade/server boundary
   * fails when it hands options to `server()` — a total failure on a
   * verified host.
   */
  readonly throwOnOptions?: boolean;
};

/**
 * Minimal v2 host context (task 2.4): the domains `setup` touches for
 * this scenario — `location` and `app` (the FR-134 identity domains the
 * probed 2.7.0 host carries), `options`, the bus subscription, and the
 * session/tool hook registries. The facade's session RPCs and tool.list
 * are stubbed to fail loudly; the goal-capture path never calls them.
 * `directory` is a sentinel so any state sourced from `ctx.location`
 * would surface in an assertion. Task 2.5 adds fault injection
 * (`faults`) and captures the tool-hook and transform registrations, so
 * the FR-124 tests can drive registered handlers and observe what
 * degraded.
 */
const startV2Plugin = async (
  directory: string,
  faults: V2Faults = {}
): Promise<{
  cleanup: () => Promise<void>;
  sessionHooks: Map<string, HookHandler>;
  toolHooks: Map<string, HookHandler>;
  toolTransform: ((editor: unknown) => void) | null;
  pushBusEvent: (event: Record<string, unknown>) => void;
}> => {
  const sessionHooks = new Map<string, HookHandler>();
  const toolHooks = new Map<string, HookHandler>();
  let toolTransform: ((editor: unknown) => void) | null = null;
  const queue: Array<Record<string, unknown>> = [];
  const waiters: Array<() => void> = [];
  const wake = (): void => {
    while (waiters.length > 0) {
      waiters.shift()!();
    }
  };
  const unused = (name: string) => async (): Promise<never> => {
    throw new Error(`${name} is not exercised by the v2 adapter wiring test`);
  };
  const ctx = {
    location: { directory },
    // FR-134 identity domain: the probed 2.7.0 setup ctx carries `app`
    // (name/version — no logging API; the facade never reads it). Its
    // presence is what `isV2Context` gates on.
    app: { name: 'opencode', version: '2.7.0' },
    options: {},
    event: {
      // The pump iterates the returned stream; the abort signal setup
      // passes ends it at cleanup.
      subscribe: (options: { signal?: AbortSignal }) => {
        options.signal?.addEventListener('abort', wake, { once: true });
        return {
          [Symbol.asyncIterator]: () => ({
            next: async (): Promise<IteratorResult<Record<string, unknown>>> => {
              const value = queue.shift();
              if (value !== undefined) {
                return { done: false, value };
              }
              if (options.signal?.aborted) {
                return { done: true, value: undefined };
              }
              await new Promise<void>((resolve) => {
                waiters.push(resolve);
              });
              const after = queue.shift();
              return after !== undefined ? { done: false, value: after } : { done: true, value: undefined };
            },
          }),
        };
      },
    },
    session: {
      hook: async (name: string, handler: HookHandler) => {
        sessionHooks.set(name, handler);
        return { dispose: async () => { sessionHooks.delete(name); } };
      },
      create: unused('session.create'),
      get: unused('session.get'),
      prompt: unused('session.prompt'),
      wait: unused('session.wait'),
      synthetic: unused('session.synthetic'),
      switchModel: unused('session.switchModel'),
      remove: unused('session.remove'),
      interrupt: unused('session.interrupt'),
      context: unused('session.context'),
    },
    tool: {
      hook: async (name: string, handler: HookHandler) => {
        if (faults.failToolHooks?.includes(name)) {
          throw new Error(`v2 host refused the ${name} registration (injected fault)`);
        }
        toolHooks.set(name, handler);
        return { dispose: async () => { toolHooks.delete(name); } };
      },
      transform: async (callback: (editor: unknown) => void) => {
        toolTransform = callback;
        return { dispose: async () => { toolTransform = null; } };
      },
      list: unused('tool.list'),
    },
  };
  // Fault injection happens after construction so the ctx literal stays
  // readable: dropping a domain is the host never offering it, and a
  // throwing getter is one that blows up when the adapter reads it.
  for (const domain of faults.drop ?? []) {
    delete (ctx as unknown as Record<string, unknown>)[domain];
  }
  if (faults.throwOnOptions) {
    Object.defineProperty(ctx, 'options', {
      get() {
        throw new Error('v2 host options domain threw when read (injected fault)');
      },
    });
  }
  const cleanup = await plugin.setup(ctx as unknown as Parameters<typeof plugin.setup>[0]);
  return {
    cleanup: cleanup ?? (async () => {}),
    sessionHooks,
    toolHooks,
    toolTransform,
    pushBusEvent: (event: Record<string, unknown>) => {
      queue.push(event);
      wake();
    },
  };
};

test('FR-132: goal, agent, command, and parentID come from session events, never ctx.location', async () => {
  await withCleanSupervisorEnv(async () => {
    // Sentinel plugin-instance directory: no per-session state may
    // derive from it — per-session data is event-sourced (design D4).
    const pluginInstanceDirectory = '/v2-plugin-instance-dir';
    const { cleanup, sessionHooks, pushBusEvent } = await startV2Plugin(pluginInstanceDirectory);
    try {
      const promptHook = sessionHooks.get('prompt');
      const contextHook = sessionHooks.get('context');
      assert.ok(typeof promptHook === 'function', 'the prompt hook registration landed');
      assert.ok(typeof contextHook === 'function', 'the context hook registration landed');

      // FR-132 scenario: a sibling session in another directory and the
      // active session both reach this plugin instance.
      pushBusEvent({ type: 'session.created', data: { sessionID: 'sib-1', parentID: 'root-2' } });
      pushBusEvent({ type: 'session.created', data: { sessionID: 'active-1', parentID: 'root-1' } });
      await settle(
        () => sessionState.peek('active-1')?.parentID === 'root-1' && sessionState.peek('sib-1')?.parentID === 'root-2'
      );

      const memoMessages: Array<{ role: string; content: Array<{ type: string; text: string }> }> = [];
      await promptHook!({ sessionID: 'active-1', messageID: 'm-1', prompt: { text: 'Fix the login bug' } });
      await contextHook!({
        sessionID: 'active-1',
        agent: 'build',
        model: { providerID: 'anthropic', id: 'claude-sonnet-4-5-20250929' },
        messages: memoMessages,
      });
      await promptHook!({ sessionID: 'active-1', messageID: 'm-2', prompt: { text: '/review fix the auth flow' } });
      await promptHook!({ sessionID: 'sib-1', messageID: 'm-3', prompt: { text: 'Unrelated sibling task' } });
      await contextHook!({
        sessionID: 'sib-1',
        agent: 'plan',
        model: { providerID: 'openai', id: 'gpt-5-codex' },
        messages: [],
      });

      const active = sessionState.get('active-1');
      assert.equal(active.goal, 'Fix the login bug');
      assert.equal(active.agent, 'build');
      assert.deepEqual(active.modelIdentity, { providerID: 'anthropic', modelID: 'claude-sonnet-4-5-20250929' });
      assert.equal(active.command, 'review');
      assert.equal(active.parentID, 'root-1');
      assert.deepEqual(active.laterUserMessages, ['/review fix the auth flow']);

      const sibling = sessionState.get('sib-1');
      assert.equal(sibling.goal, 'Unrelated sibling task');
      assert.equal(sibling.agent, 'plan');
      assert.deepEqual(sibling.modelIdentity, { providerID: 'openai', modelID: 'gpt-5-codex' });
      assert.equal(sibling.command, undefined);
      assert.equal(sibling.parentID, 'root-2');

      // ctx.location is recorded at setup only — no per-session state
      // field equals the plugin-instance directory.
      for (const state of [active, sibling]) {
        assert.equal(Object.values(state).includes(pluginInstanceDirectory), false);
      }

      // The memo the context hook pushed renders the event-sourced goal.
      assert.ok(memoMessages.length > 0, 'the context hook pushed a memo message');
      const memoText = memoMessages.map((m) => m.content.map((p) => p.text).join('')).join('');
      assert.ok(memoText.includes('Session goal:'));
      assert.ok(memoText.includes('Fix the login bug'));

      // FR-072 command lifecycle: an idle transition ends the task, and
      // the next human prompt clears the command.
      pushBusEvent({ type: 'session.idle', data: { sessionID: 'active-1' } });
      await settle(() => sessionState.peek('active-1')?.commandEnded === true);
      await promptHook!({ sessionID: 'active-1', messageID: 'm-4', prompt: { text: 'Now write the docs' } });
      assert.equal(sessionState.get('active-1').command, undefined);
    } finally {
      await cleanup();
    }
  });
});

test('FR-132: the plugin\'s own side sessions are suppressed on v2', async () => {
  await withCleanSupervisorEnv(async () => {
    const { cleanup, sessionHooks, pushBusEvent } = await startV2Plugin('/v2-plugin-instance-dir');
    try {
      // The event hook registers any session whose title carries a
      // side-session marker (FR-099) — the v2 path keeps that contract.
      pushBusEvent({ type: 'session.created', data: { sessionID: 'aud-1', title: 'supervisor-audit @ claude' } });
      await settle(() => sharedSupervisorState().sideSessionIds.has('aud-1'));
      await sessionHooks.get('prompt')!({ sessionID: 'aud-1', prompt: { text: 'Audit this step' } });
      await sessionHooks.get('context')!({
        sessionID: 'aud-1',
        agent: 'build',
        model: { providerID: 'anthropic', id: 'claude-sonnet-4-5-20250929' },
        messages: [],
      });
      assert.equal(sessionState.peek('aud-1'), undefined);
    } finally {
      sharedSupervisorState().sideSessionIds.delete('aud-1');
      await cleanup();
    }
  });
});

test('FR-124: v2 operator wording says the auditor lookup is unavailable, not pending (fix-loop iteration 3)', async () => {
  await withCleanSupervisorEnv(async () => {
    // The facade's config.get always rejects on v2, so a v2 load with
    // no auditorModel must log v2-specific wording. hostRuntime is
    // assigned AFTER setup()'s delegated server() call — this test
    // drives the real entry order, so an entry-order clobber falls
    // back to the v1 wording and fails here.
    const infos: string[] = [];
    const warns: string[] = [];
    const originalLog = console.log;
    const originalWarn = console.warn;
    console.log = (...args: unknown[]) => {
      infos.push(args.map(String).join(' '));
    };
    console.warn = (...args: unknown[]) => {
      warns.push(args.map(String).join(' '));
    };
    try {
      logIdentityState.identityLogged = false;
      logIdentityState.identitySaidNoModel = false;
      const { cleanup, sessionHooks } = await startV2Plugin('/v2-plugin-instance-dir');
      try {
        // First hook: config resolution runs, the identity line logs,
        // and the derived-lookup warning follows it.
        await sessionHooks.get('context')!({
          sessionID: 's-wording',
          agent: 'build',
          model: { providerID: 'anthropic', id: 'claude-sonnet-4-5-20250929' },
          messages: [],
        });
        const infoText = infos.join('\n');
        assert.ok(
          infoText.includes('unavailable on v2 — set auditorModel'),
          `identity line must carry the v2 wording: ${infoText}`
        );
        assert.ok(
          !infoText.includes('pending host lookup'),
          `identity line must not promise a v1 host lookup: ${infoText}`
        );
        const warnText = warns.join('\n');
        assert.ok(
          warnText.includes('the OpenCode v2 plugin context has no config domain'),
          `warning must name the permanent failure: ${warnText}`
        );
        assert.ok(
          !warnText.includes('will retry on the next event'),
          `warning must not promise a retry that cannot succeed: ${warnText}`
        );
      } finally {
        await cleanup();
      }
    } finally {
      console.log = originalLog;
      console.warn = originalWarn;
    }
  });
});

// ── Error boundaries (FR-124, task 2.5) ─────────────────────────────

test('FR-124: a refused security wiring records protected inactive-guard notices and keeps the other wirings live', async () => {
  await withCleanSupervisorEnv(async () => {
    // On v2 the facade's app.log falls back to console writes, so the
    // load-time log entries land there — capture both sinks.
    const errors: string[] = [];
    const warns: string[] = [];
    const originalError = console.error;
    const originalWarn = console.warn;
    console.error = (...args: unknown[]) => {
      errors.push(args.map(String).join(' '));
    };
    console.warn = (...args: unknown[]) => {
      warns.push(args.map(String).join(' '));
    };
    try {
      const { cleanup, sessionHooks, toolHooks } = await startV2Plugin('/v2-plugin-instance-dir', {
        failToolHooks: ['execute.before'],
      });
      try {
        // The session born under the degraded load carries the notices
        // in protected system slots (seeded by sessionState.get).
        const state = sessionState.get('s-security');
        const blockers = state.agentReports.filter((entry) => entry.system === true);
        assert.equal(blockers.length, 3, 'one protected blocker record per inactive guard');
        const blockerText = blockers.map((entry) => entry.text).join('\n');
        assert.ok(blockerText.includes('the tool guard'));
        assert.ok(blockerText.includes('the external-access gate'));
        assert.ok(blockerText.includes('the protected-state check'));
        for (const entry of blockers) {
          assert.equal(entry.kind, 'blocker');
          assert.ok(entry.text.startsWith('supervisor:'));
          assert.ok(entry.text.includes('tool.execute.before wiring unavailable'));
        }
        const deviations = state.agentReports.filter((entry) => entry.system !== true);
        assert.equal(deviations.length, 1, 'the repair convenience degraded with it');
        assert.equal(deviations[0].kind, 'deviation');
        assert.ok(deviations[0].text.includes('tool-argument repair'));

        // The registration path was attempted before declaring inactive,
        // and the load-time log entries name the guards.
        assert.ok(warns.join('\n').includes('registration path failed'));
        const errorLines = errors.join('\n');
        assert.ok(errorLines.includes('the tool guard inactive'));
        assert.ok(errorLines.includes('the external-access gate inactive'));
        assert.ok(errorLines.includes('the protected-state check inactive'));

        // FR-005: one refused wiring must not take the others down.
        assert.ok(sessionHooks.has('context'));
        assert.ok(sessionHooks.has('prompt'));
        assert.ok(toolHooks.has('execute.after'));

        // The memo repeats the notice (FR-124: MAY repeat, never the
        // sole carrier) — renderReports always carries system records.
        const memoMessages: Array<{ role: string; content: Array<{ type: string; text: string }> }> = [];
        await sessionHooks.get('context')!({
          sessionID: 's-security',
          agent: 'build',
          model: { providerID: 'anthropic', id: 'claude-sonnet-4-5-20250929' },
          messages: memoMessages,
        });
        const memoText = memoMessages.map((m) => m.content.map((p) => p.text).join('')).join('');
        assert.ok(memoText.includes('the tool guard is inactive in this session'));
      } finally {
        await cleanup();
      }
    } finally {
      console.error = originalError;
      console.warn = originalWarn;
    }
  });
});

test('FR-124: unload clears the degradation registry so sessions born after it seed nothing', async () => {
  await withCleanSupervisorEnv(async () => {
    const { cleanup } = await startV2Plugin('/v2-plugin-instance-dir', {
      failToolHooks: ['execute.before'],
    });
    try {
      // The registry exists for this: a session born under the
      // degraded load carries the notices.
      const during = sessionState.get('s-registry-during');
      assert.ok(during.agentReports.length > 0, 'a session born under the degraded load is seeded');
    } finally {
      await cleanup();
    }
    // Unload ends the load: the registry must not outlive it, or any
    // session initialized later — in any test file sharing this
    // process under bun test — seeds notices from a dead load. The
    // audit suite's empty-session memo test failed exactly that way.
    const after = sessionState.get('s-registry-after');
    assert.deepEqual(after.agentReports, []);
  });
});

test('FR-124: a missing event domain degrades only the bus features without claiming a guard went dark', async () => {
  await withCleanSupervisorEnv(async () => {
    const { cleanup, sessionHooks, toolHooks } = await startV2Plugin('/v2-plugin-instance-dir', {
      drop: ['event'],
    });
    try {
      const state = sessionState.get('s-convenience');
      assert.equal(state.agentReports.length, 1, 'exactly one degradation record');
      const [record] = state.agentReports;
      assert.equal(record.system, undefined, 'a convenience degradation is evictable, not protected');
      assert.equal(record.kind, 'deviation');
      assert.ok(record.text.includes('audit steering'));
      assert.ok(record.text.includes('text tool-call recovery'));
      assert.ok(record.text.includes('event.subscribe wiring unavailable'));
      // The guards ride a different wiring and stayed live — no false
      // guard notice may be recorded.
      assert.equal(state.agentReports.some((entry) => entry.kind === 'blocker'), false);
      assert.ok(toolHooks.has('execute.before'), 'the security wiring registered');
      assert.ok(sessionHooks.has('context'), 'the memo wiring registered');
    } finally {
      await cleanup();
    }
  });
});

test('FR-124: a total server failure records the full wiring manifest and setup still resolves', async () => {
  await withCleanSupervisorEnv(async () => {
    const errors: string[] = [];
    const warns: string[] = [];
    const originalError = console.error;
    const originalWarn = console.warn;
    console.error = (...args: unknown[]) => {
      errors.push(args.map(String).join(' '));
    };
    console.warn = (...args: unknown[]) => {
      warns.push(args.map(String).join(' '));
    };
    try {
      // ctx.options throws when read (throwOnOptions): the host still
      // verifies as v2 — FR-134 never reads options — but the
      // facade/server boundary fails before any wiring exists and the
      // mode is unknowable. The manifest must record guards included,
      // and setup must resolve (never interrupt). The old injection
      // dropped `location`; that now no-ops per FR-134 instead.
      const { cleanup, sessionHooks, toolHooks } = await startV2Plugin('/v2-plugin-instance-dir', {
        throwOnOptions: true,
      });
      await cleanup();
      assert.equal(sessionHooks.size, 0, 'no session wiring registered');
      assert.equal(toolHooks.size, 0, 'no tool wiring registered');
      const state = sessionState.get('s-total');
      const blockers = state.agentReports.filter((entry) => entry.system === true);
      assert.equal(blockers.length, 3, 'guards recorded inactive even with the mode unknowable');
      assert.equal(
        state.agentReports.filter((entry) => entry.system !== true).length,
        6,
        'every wiring convenience recorded'
      );
      // The facade logger's app.log falls back to the console (v2 ctx.app
      // has no logging API), so the load-time entries land there.
      const errorLines = errors.join('\n');
      assert.ok(errorLines.includes('the tool guard inactive'));
      const warnLines = warns.join('\n');
      assert.ok(warnLines.includes('the agent-console tools (report, recall, request_audit) disabled'));
    } finally {
      console.error = originalError;
      console.warn = originalWarn;
    }
  });
});

test('FR-124: a registered security check fails closed — the deliberate block propagates to the v2 host', async () => {
  await withCleanSupervisorEnv(async () => {
    const { cleanup, toolHooks } = await startV2Plugin('/v2-plugin-instance-dir');
    try {
      const beforeHook = toolHooks.get('execute.before');
      assert.ok(typeof beforeHook === 'function', 'the security wiring registered');
      // The reward-hacking block (a bash call carrying --no-verify) must
      // reject: the v2 before-hook carries no catch, so the guard's
      // deliberate throw reaches the host — failing closed.
      await assert.rejects(
        beforeHook({
          tool: 'bash',
          sessionID: 's-fail-closed',
          id: 'call-1',
          input: { command: 'git commit --no-verify' },
        }),
        /Execution blocked/
      );
    } finally {
      await cleanup();
    }
  });
});

test('FR-124: an agent-report flood never evicts the protected inactive-guard notices', async () => {
  await withCleanSupervisorEnv(async () => {
    const { cleanup, sessionHooks, toolTransform } = await startV2Plugin('/v2-plugin-instance-dir', {
      failToolHooks: ['execute.before'],
    });
    try {
      // Drive the real report tool through the captured transform — the
      // same path the v2 host would take.
      assert.ok(typeof toolTransform === 'function', 'the console tools wiring registered');
      const editorTools = new Map<
        string,
        { name: string; execute: (args: unknown, context: Record<string, unknown>) => Promise<{ content: string }> }
      >();
      toolTransform({
        add: (definition: { name: string }) => {
          editorTools.set(definition.name, definition as never);
        },
      });
      const reportTool = editorTools.get('report');
      assert.ok(reportTool, 'the report tool registered through the transform');

      // The session starts with the seeded degradation records.
      const seeded = sessionState.get('s-flood').agentReports;
      assert.equal(seeded.filter((entry) => entry.system === true).length, 3);

      for (let i = 0; i < 12; i += 1) {
        const result = await reportTool.execute({ kind: 'note', text: `flood ${i}` }, { sessionID: 's-flood' });
        assert.ok(result.content.includes(`flood ${i}`), 'the tool echoes the stored report');
      }

      // After 12 agent reports against the default cap of 5: the
      // protected notices survived, the evictable repair deviation was
      // flooded out (by design), and FR-035 still bounds the agent
      // records.
      const reports = sessionState.get('s-flood').agentReports;
      assert.equal(reports.filter((entry) => entry.system === true).length, 3, 'the guard notices survived the flood');
      assert.ok(reports.slice(0, 3).every((entry) => entry.system === true), 'system records sit first');
      assert.deepEqual(
        reports
          .filter((entry) => entry.system !== true)
          .map((entry) => entry.text),
        ['flood 7', 'flood 8', 'flood 9', 'flood 10', 'flood 11']
      );
      assert.equal(reports.some((entry) => entry.text.includes('tool-argument repair')), false);

      // The memo still renders the protected notices after the flood.
      const memoMessages: Array<{ role: string; content: Array<{ type: string; text: string }> }> = [];
      await sessionHooks.get('context')!({
        sessionID: 's-flood',
        agent: 'build',
        model: { providerID: 'anthropic', id: 'claude-sonnet-4-5-20250929' },
        messages: memoMessages,
      });
      const memoText = memoMessages.map((m) => m.content.map((p) => p.text).join('')).join('');
      assert.ok(memoText.includes('the tool guard is inactive in this session'));
    } finally {
      await cleanup();
    }
  });
});

// ── v1 host quiet (task 2.1, FR-133, FR-134) ─────────────────────────

/**
 * The ctx the OpenCode v1 terminal app (1.19.0) hands `setup()`, probed
 * on the real binary: nine reduced domains, and neither v2 identity
 * domain (`location`, `app`) nor any registration domain. The 2.17
 * release wired this ctx as v2 anyway and printed nine
 * `v2 adapter: ... wiring failed` lines over a working v1 load
 * (issue #196, FR-133); `isV2Context` now fails it before any wiring
 * runs (FR-134). The values are minimal on purpose: verification reads
 * only the identity domains, so nothing else on this path may be read
 * at all. The real-binary gate is the CI v1 leg (FR-138, task 4.1);
 * this simulation pins the unit contract.
 */
const v1TerminalCtx = (): Record<string, unknown> => ({
  options: {},
  agent: {},
  aisdk: {},
  catalog: {},
  command: {},
  integration: {},
  plugin: {},
  reference: {},
  skill: {},
});

/**
 * Registration-domain canaries for the FR-134 no-op tests: every v2
 * surface `setup()` could wire, each call recorded into `wired`. A
 * non-v2 ctx carrying these must still no-op — the registration domains
 * do not gate verification — so `wired` must stay empty; a gate that
 * regressed to checking registrations instead of identity wires here
 * and fails the test.
 */
const registrationCanaries = (): { domains: Record<string, unknown>; wired: string[] } => {
  const wired: string[] = [];
  const mark = (name: string) => (): void => {
    wired.push(name);
  };
  return {
    wired,
    domains: {
      event: { subscribe: mark('event.subscribe') },
      session: { hook: mark('session.hook') },
      tool: { hook: mark('tool.hook'), transform: mark('tool.transform') },
    },
  };
};

/**
 * Captures the console sinks v2 adapter log lines reach —
 * `writeV2LogEntry` maps info/warn/error onto console.log/warn/error —
 * and returns the captured lines plus a restore for the originals.
 * Section-local so the existing tests' inline captures stay untouched.
 */
const captureConsole = (): { lines: string[]; restore: () => void } => {
  const lines: string[] = [];
  const originalLog = console.log;
  const originalWarn = console.warn;
  const originalError = console.error;
  const push = (args: unknown[]): void => {
    lines.push(args.map(String).join(' '));
  };
  console.log = (...args: unknown[]) => push(args);
  console.warn = (...args: unknown[]) => push(args);
  console.error = (...args: unknown[]) => push(args);
  return {
    lines,
    restore: () => {
      console.log = originalLog;
      console.warn = originalWarn;
      console.error = originalError;
    },
  };
};

/**
 * The FR-133 quiet assertion: not one captured line may carry a v2
 * adapter line. The ban covers only v2-adapter-originated output, so
 * any other line a v1 side prints is none of this test's business.
 *
 * @param lines Every console line captured during the setup window.
 */
const assertNoV2AdapterLines = (lines: readonly string[]): void => {
  assert.equal(
    lines.some((line) => line.includes('v2 adapter')),
    false,
    `a v1 host must see no 'v2 adapter' line (FR-133): ${lines.join('\n')}`
  );
};

// ── isV2Context contract (FR-134; direct return-value assertions) ────

/**
 * Direct assertions on the `isV2Context` decision table (FR-134). The
 * setup()-driven tests below pin the no-op end to end, but Gaze scores
 * contract coverage per function: a predicate whose result is only ever
 * observed through setup()'s internal branches maps to no asserted
 * contract, and the new-function GazeCRAP gate failed CI on exactly
 * that (GazeCRAP 42 over the 15 threshold, at CRAP 6). Asserting the
 * return value itself, across every branch, is the contract.
 */
test('FR-134: isV2Context returns true only for a ctx carrying both v2 identity domains', () => {
  // The probed 2.7.0 shape: location.directory is a string and app is
  // present. Only presence gates — app's value is never read.
  assert.equal(
    isV2Context({ location: { directory: '/workspace' }, app: { name: 'opencode', version: '2.7.0' } }),
    true
  );
  assert.equal(isV2Context({ location: { directory: '' }, app: 0 }), true);
});

test('FR-134: isV2Context returns false for the probed v1 terminal ctx and any ctx missing an identity domain', () => {
  // The reproduction ctx from issue #196: nine reduced domains, neither
  // identity domain — this exact shape once wired as v2.
  assert.equal(isV2Context(v1TerminalCtx()), false);
  const base: Record<string, unknown> = { location: { directory: '/workspace' }, app: {} };
  assert.equal(isV2Context({ location: { directory: '/workspace' } }), false);
  assert.equal(isV2Context({ ...base, app: undefined }), false);
  assert.equal(isV2Context({ ...base, app: null }), false);
  assert.equal(isV2Context({ app: {} }), false);
  assert.equal(isV2Context({ ...base, location: null }), false);
  assert.equal(isV2Context({ ...base, location: { directory: 42 } }), false);
});

test('FR-134: isV2Context reads null, undefined, and primitives as not-v2 without throwing', () => {
  assert.equal(isV2Context(undefined), false);
  assert.equal(isV2Context(null), false);
  assert.equal(isV2Context('opencode'), false);
  assert.equal(isV2Context(42), false);
  assert.equal(isV2Context(true), false);
});

test('FR-134: a hostile ctx whose identity reads throw reads as not-v2, never escaping setup()', () => {
  // Verification is exception-safe (FR-134): every identity read sits in
  // the try, so a throwing getter is a false, not a crash.
  const throwingLocation = {
    app: {},
    get location(): unknown {
      throw new Error('location getter threw');
    },
  };
  assert.equal(isV2Context(throwingLocation), false);
  const throwingDirectory = {
    app: {},
    location: {
      get directory(): unknown {
        throw new Error('directory getter threw');
      },
    },
  };
  assert.equal(isV2Context(throwingDirectory), false);
  const throwingApp = {
    location: { directory: '/workspace' },
    get app(): unknown {
      throw new Error('app getter threw');
    },
  };
  assert.equal(isV2Context(throwingApp), false);
});

test('FR-133/FR-134: a v1 terminal host ctx leaves setup() quiet, with no v2 adapter lines and no degradation records', async () => {
  await withCleanSupervisorEnv(async () => {
    const captured = captureConsole();
    try {
      // The reproduction: this exact ctx shape once wired as v2 and
      // logged nine wiring failures over the working v1 load (FR-133).
      const cleanup = await plugin.setup(v1TerminalCtx() as unknown as Parameters<typeof plugin.setup>[0]);
      assert.ok(typeof cleanup === 'function', 'setup resolves to its cleanup');
      await cleanup();
      // FR-134 scenario: repeated setup() is harmless — the second call
      // is identical and changes nothing.
      const again = await plugin.setup(v1TerminalCtx() as unknown as Parameters<typeof plugin.setup>[0]);
      assert.ok(typeof again === 'function');
      await again();
      assertNoV2AdapterLines(captured.lines);
      // No degradation record exists for a session to seed: the registry
      // copies into fresh sessions (sessionState.get), so an empty
      // report set is the observable.
      assert.deepEqual(sessionState.get('s-v1-terminal-quiet').agentReports, []);
    } finally {
      captured.restore();
    }
  });
});

test('FR-134: registration domains do not gate verification, so a non-v2 ctx carrying them wires nothing', async () => {
  await withCleanSupervisorEnv(async () => {
    const captured = captureConsole();
    try {
      const canaries = registrationCanaries();
      // Every registration surface is present and callable, but the
      // identity domains are absent: the gate must fail this ctx, and
      // the canaries prove no registration was even attempted.
      const cleanup = await plugin.setup({ ...canaries.domains } as unknown as Parameters<typeof plugin.setup>[0]);
      assert.ok(typeof cleanup === 'function');
      await cleanup();
      assert.deepEqual(canaries.wired, [], 'no registration domain may be touched');
      assertNoV2AdapterLines(captured.lines);
      assert.deepEqual(sessionState.get('s-v1-canary-quiet').agentReports, []);
    } finally {
      captured.restore();
    }
  });
});

test('FR-134: setup() no-ops on an undefined, null, or primitive ctx', async () => {
  await withCleanSupervisorEnv(async () => {
    const captured = captureConsole();
    try {
      // A v1 host may pass nothing at all; the exception-safe
      // verification reads a null or primitive ctx as not-v2 rather
      // than throwing (FR-134).
      for (const ctx of [undefined, null, 'terminal', 42]) {
        const cleanup = await plugin.setup(ctx as unknown as Parameters<typeof plugin.setup>[0]);
        assert.ok(typeof cleanup === 'function');
        await cleanup();
      }
      assertNoV2AdapterLines(captured.lines);
      assert.deepEqual(sessionState.get('s-v1-nonobject-quiet').agentReports, []);
    } finally {
      captured.restore();
    }
  });
});

test('FR-134: a hostile ctx whose identity reads throw cannot crash setup() and stays quiet', async () => {
  await withCleanSupervisorEnv(async () => {
    const captured = captureConsole();
    try {
      const canaries = registrationCanaries();
      const ctx: Record<string, unknown> = { ...canaries.domains };
      Object.defineProperty(ctx, 'location', {
        get() {
          throw new Error('hostile ctx: the location read threw');
        },
      });
      Object.defineProperty(ctx, 'app', {
        get() {
          throw new Error('hostile ctx: the app read threw');
        },
      });
      // The verification is exception-safe (FR-134): the throwing
      // getter reads as not-v2 inside isV2Context's try/catch, so this
      // await is itself the assertion that no exception escapes
      // setup() on the unverified path.
      const cleanup = await plugin.setup(ctx as unknown as Parameters<typeof plugin.setup>[0]);
      assert.ok(typeof cleanup === 'function');
      await cleanup();
      assert.deepEqual(canaries.wired, [], 'nothing may be wired from a hostile ctx');
      assertNoV2AdapterLines(captured.lines);
      assert.deepEqual(sessionState.get('s-v1-hostile-quiet').agentReports, []);
    } finally {
      captured.restore();
    }
  });
});

// ── v1 server still works (task 2.2, FR-135) ─────────────────────────

/** Event-hook input shape, for casting deliberately undeclared event payloads. */
type EventHookInput = Parameters<NonNullable<Hooks['event']>>[0];

/**
 * A v1 plugin input whose `config.get` always rejects (task 2.2, FR-135):
 * with every other auditor-model source cleared (`withCleanSupervisorEnv`
 * plus its isolated XDG root), a failing host lookup is the only way to
 * reach the missing-auditor identity wording — the module-private
 * `hostRuntime` marker's one observable read ('pending host lookup' on v1,
 * 'unavailable on v2 — set auditorModel' on v2). The shared mocks resolve
 * a derived model instead, which suppresses that read entirely, so this
 * harness keeps its own `app.log` recorder and a rejecting `config.get`,
 * after the `serverHarness` precedent in config-file.test.ts.
 *
 * @param directory The project directory the input serves.
 * @returns The input and every log entry its app sink recorded.
 */
const lookupFailingInput = (
  directory: string
): { input: PluginInput; logEntries: Array<{ level: string; message: string }> } => {
  const logEntries: Array<{ level: string; message: string }> = [];
  const input = {
    client: {
      session: {
        create: async () => ({ data: { id: 'mock-side-session' } }),
        prompt: async () => ({ data: { info: {}, parts: [] } }),
        promptAsync: async () => ({}),
        abort: async () => ({}),
        delete: async () => ({}),
      },
      app: {
        log: async (request: unknown) => {
          const body = (request as { body?: { level?: string; message?: string } }).body;
          logEntries.push({ level: body?.level ?? '', message: body?.message ?? '' });
          return {};
        },
      },
      config: {
        get: async (): Promise<never> => {
          throw new Error('config listener not up (v1 harness)');
        },
      },
    },
    directory,
  };
  return { input: input as unknown as PluginInput, logEntries };
};

test('FR-135: a setup() no-op leaves server() functional and hostRuntime stays v1 across repeated calls', async () => {
  await withCleanSupervisorEnv(async () => {
    const captured = captureConsole();
    try {
      // The v1 terminal host calls setup() too — and may keep calling it.
      // Every call must no-op (FR-134): none may invoke server() or touch
      // the host-runtime marker (FR-135). Under bun test all files share
      // one process, so the v2 tests earlier in this file legitimately
      // leave the marker at 'v2' here; the marker is only observed below,
      // after server() — whose first statement pins 'v1' — has run, which
      // is exactly the v1-host order FR-135 describes.
      for (let i = 0; i < 2; i += 1) {
        const cleanup = await plugin.setup(v1TerminalCtx() as unknown as Parameters<typeof plugin.setup>[0]);
        assert.ok(typeof cleanup === 'function');
        await cleanup();
      }

      // FR-135 scenario: v1 server() still works after the setup no-op —
      // every hook, tool, and transform registers normally.
      const { input, logEntries } = lookupFailingInput('/tmp/supervisor-v1-fr135');
      const hooks = await plugin.server(input);
      assert.ok(typeof hooks.event === 'function', 'the event hook registered');
      assert.ok(typeof hooks['chat.message'] === 'function', 'the goal-capture hook registered');
      assert.ok(typeof hooks['tool.execute.before'] === 'function', 'the tool-guard hook registered');
      assert.ok(typeof hooks['tool.execute.after'] === 'function', 'the after hook registered');
      assert.ok(typeof hooks['command.execute.before'] === 'function', 'the command hook registered');
      assert.ok(
        typeof hooks['experimental.chat.messages.transform'] === 'function',
        'the memo transform registered'
      );
      assert.ok(hooks.tool !== undefined, 'the console tools registered');
      assert.deepEqual(
        Object.keys(hooks.tool).sort(),
        ['forget_reminder', 'recall', 'remind_me', 'report', 'request_audit'],
        'the five-tool console surface registered'
      );
      assert.ok(typeof hooks.dispose === 'function', 'dispose registered');

      // hostRuntime is module-private; its observable read is the
      // missing-auditor identity wording, which only renders when no
      // auditor model resolved AND the host lookup failed — this harness
      // guarantees both. The identity line is once-per-process (FR-055),
      // so the flags reset per observation (the fix-loop-iteration-3
      // precedent).
      const identityLines = (): Array<{ level: string; message: string }> =>
        logEntries.filter((entry) => entry.level === 'info' && entry.message.includes('loaded (mode:'));
      const dispatchPart = (id: string, messageID: string): Promise<void> =>
        hooks.event!({
          event: {
            type: 'message.part.updated',
            properties: { part: completedReasoningPart({ sessionID: 's-v1-fr135', id, messageID }) },
          },
        } as unknown as EventHookInput);

      // Observation 1: after setup() no-ops and server(), the marker is v1.
      logIdentityState.identityLogged = false;
      logIdentityState.identitySaidNoModel = false;
      await dispatchPart('part-fr135-1', 'msg-fr135-1');
      await settle(() => identityLines().length >= 1);
      assert.ok(identityLines().length >= 1, 'the identity line landed after the dispatch');
      const firstIdentity = identityLines()[0].message;
      assert.ok(firstIdentity.includes('pending host lookup'), `identity line must carry the v1 wording: ${firstIdentity}`);
      assert.ok(!firstIdentity.includes('unavailable on v2'), `identity line must not carry the v2 wording: ${firstIdentity}`);
      const warnText = logEntries.filter((entry) => entry.level === 'warn').map((entry) => entry.message).join('\n');
      assert.ok(warnText.includes('host model lookup failed'), `warning must name the v1 retry posture: ${warnText}`);
      assert.ok(!warnText.includes('has no config domain'), `warning must not claim a v2 config domain: ${warnText}`);
      // The dispatched step passed the deterministic invariants on the v1
      // load — server() is not merely registered but supervising.
      assert.deepEqual(sessionState.get('s-v1-fr135').verifiedSteps, [
        { text: 'the rate = 24 * 15 = 360', passed: true },
      ]);

      // A repeated setup() call with the v1 load live: the no-op must not
      // flip the marker, and the load must keep supervising. This is the
      // observation that fails against the pre-fix code, where a non-v2
      // ctx wired as v2, flipped hostRuntime, and seeded its wiring
      // failures into the registry.
      const noopAgain = await plugin.setup(v1TerminalCtx() as unknown as Parameters<typeof plugin.setup>[0]);
      await noopAgain();
      logIdentityState.identityLogged = false;
      logIdentityState.identitySaidNoModel = false;
      await dispatchPart('part-fr135-2', 'msg-fr135-2');
      await settle(() => identityLines().length >= 2);
      assert.ok(identityLines().length >= 2, 'the identity line re-landed after the no-op');
      const secondIdentity = identityLines()[1].message;
      assert.ok(secondIdentity.includes('pending host lookup'), `the no-op must not flip the marker: ${secondIdentity}`);
      assert.ok(!secondIdentity.includes('unavailable on v2'), `the no-op must not flip the marker: ${secondIdentity}`);
      assert.equal(
        sessionState.get('s-v1-fr135').verifiedSteps.length,
        2,
        'the live v1 load kept supervising across the no-op'
      );

      // FR-135 scenario: v1-only hostRuntime stays v1 AND no v2 records
      // exist — a fresh session seeds nothing from the registry, and no
      // v2 adapter line reached any console.
      assert.deepEqual(sessionState.get('s-v1-fr135-records').agentReports, []);
      assertNoV2AdapterLines(captured.lines);
      await hooks.dispose!();
    } finally {
      captured.restore();
    }
  });
});

// ── v1 guards remain active (task 2.3, FR-137) ────────────────────────

// The fixtures below are copied from test/arg-repair.test.ts: task 2.3
// must prove the v1 load keeps the repair working, so the canonical
// failure shape (a null `questions` array), its schema, and the
// model-tier reply all stay identical to the per-feature suite.

/** The question tool's parameter schema, in the $defs/$ref shape the tool list advertises. */
const QUESTION_SCHEMA = {
  type: 'object',
  properties: {
    questions: { type: 'array', items: { $ref: '#/$defs/QuestionPrompt' } },
  },
  required: ['questions'],
  $defs: {
    QuestionPrompt: {
      type: 'object',
      properties: {
        question: { type: 'string' },
        header: { type: 'string' },
        options: {
          type: 'array',
          items: {
            type: 'object',
            properties: { label: { type: 'string' }, description: { type: 'string' } },
            required: ['label', 'description'],
          },
        },
        multiple: { type: 'boolean' },
      },
      required: ['question', 'header', 'options'],
    },
  },
};

/** The PR #890 review question GLM 5.3 kept failing to emit correctly. */
const VALID_QUESTIONS = [
  {
    question: 'Post GitHub review?',
    header: 'Review action',
    options: [
      { label: 'Post', description: 'Submit the review' },
      { label: 'Hold', description: 'Keep drafting' },
    ],
    multiple: false,
  },
];

const BASH_SCHEMA = {
  type: 'object',
  properties: { command: { type: 'string' }, timeout: { type: 'number' } },
  required: ['command'],
};

/** The reasoning evidence recovered from the assistant message that emitted the call. */
const EVIDENCE_REASONING =
  'The review summary is done. I should ask whether to post it, with Post and Hold options.';

/**
 * Session messages as client.session.messages returns them: the
 * in-progress assistant message that emitted the pending question call.
 * It carries both the model identity the repair's schema lookup needs
 * and the reasoning the repair prompt embeds as evidence.
 */
const EVIDENCE_MESSAGES = [
  {
    info: {
      id: 'msg_a',
      sessionID: 'sess_1',
      role: 'assistant',
      providerID: 'enmaas',
      modelID: 'glm-5-3',
      time: { created: 1 },
    },
    parts: [
      { type: 'reasoning', text: EVIDENCE_REASONING },
      { type: 'tool', callID: 'call-1', tool: 'question', state: { status: 'pending' } },
    ],
  },
];

/** The repair model's canonical success reply. */
const REPAIRED_RESPONSE = JSON.stringify({ args: { questions: VALID_QUESTIONS } });

/** What client.tool.list returns for the session's provider/model. */
const TOOL_LIST = [
  { id: 'question', description: 'Ask the user questions', parameters: QUESTION_SCHEMA },
  { id: 'bash', description: 'Run a shell command', parameters: BASH_SCHEMA },
];

/** Hook map with chat.message loosened for raw payloads (arg-repair.test.ts precedent). */
type DispatchHooks = Hooks & {
  'chat.message'?(input: unknown, output: unknown): Promise<void>;
};

/** Dispatches one tool.execute.before through the hook with raw args. */
function dispatchV1ToolBefore(
  hooks: Hooks,
  sessionID: string,
  tool: string,
  args: unknown,
  callID = 'call-1'
): Promise<void> {
  return hooks['tool.execute.before']!({ tool, sessionID, callID }, { args });
}

/** Dispatches one user chat.message carrying the session's model identity. */
function dispatchV1ChatMessage(
  hooks: Hooks,
  sessionID: string,
  model?: { providerID: string; modelID: string }
): Promise<void> {
  const dispatch = hooks as DispatchHooks;
  return dispatch['chat.message']!(
    { sessionID, model },
    {
      message: { id: 'm1', role: 'user' },
      parts: [{ type: 'text', text: 'Ship the supervisor.' }],
    }
  );
}

/**
 * Isolates the account-home supervisor-config tier around `run`
 * (FR-137): a developer machine may carry a home config whose global
 * values — a lockGuards lock above all — override the plugin-options
 * tier these tests drive, which would flip repair-only back to full
 * and strip the options-tier gate setting. The external-access suite
 * overrides the same lookup (FR-075); the override restores on exit.
 */
async function withIsolatedAccountHome(run: () => Promise<void>): Promise<void> {
  const savedAccountHome = configPathState.accountHome;
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'supervisor-fr137-home-'));
  configPathState.accountHome = () => home;
  try {
    await run();
  } finally {
    configPathState.accountHome = savedAccountHome;
    fs.rmSync(home, { recursive: true, force: true });
  }
}

/**
 * Starts the v1 load exactly as a terminal host would (task 2.3,
 * FR-137): setup() first — the no-op under test — then server() with
 * the given plugin-options config tier. The client records every app
 * log entry and repair-relevant call; its session messages carry the
 * repair evidence fixture and its tool list serves the question and
 * bash schemas, after repairPluginInput in test/arg-repair.test.ts.
 * The recording app.log overrides silentClientSurface's silent sink
 * so the block entries (FR-012) stay observable.
 */
async function startV1Supervised(
  directory: string,
  config?: Record<string, unknown>
): Promise<{
  hooks: Hooks;
  logEntries: Array<{ level: string; message: string }>;
  promptTexts: string[];
  toolListQueries: Array<Record<string, unknown>>;
}> {
  const cleanup = await plugin.setup(v1TerminalCtx() as unknown as Parameters<typeof plugin.setup>[0]);
  await cleanup();
  const logEntries: Array<{ level: string; message: string }> = [];
  const promptTexts: string[] = [];
  const toolListQueries: Array<Record<string, unknown>> = [];
  const input = {
    client: {
      session: {
        create: async () => ({ data: { id: 'fr137-side-session' } }),
        prompt: async (request: unknown) => {
          const body = (request as { body?: { parts?: Array<{ text?: unknown }> } }).body;
          const text = body?.parts?.[0]?.text;
          promptTexts.push(typeof text === 'string' ? text : '');
          return { data: { info: {}, parts: [{ type: 'text', text: REPAIRED_RESPONSE }] } };
        },
        promptAsync: async () => ({}),
        abort: async () => ({}),
        delete: async () => ({}),
        messages: async () => ({ data: EVIDENCE_MESSAGES }),
      },
      tool: {
        list: async (request: unknown) => {
          toolListQueries.push((request as { query?: Record<string, unknown> }).query ?? {});
          return { data: TOOL_LIST };
        },
      },
      ...silentClientSurface,
      app: {
        log: async (request: unknown) => {
          const body = (request as { body?: { level?: string; message?: string } }).body;
          logEntries.push({ level: body?.level ?? '', message: body?.message ?? '' });
          return {};
        },
      },
    },
    directory,
  };
  const hooks = await plugin.server(
    input as unknown as PluginInput,
    config === undefined ? undefined : ({ config } as unknown as PluginOptions)
  );
  return { hooks, logEntries, promptTexts, toolListQueries };
}

test('FR-137: after a terminal setup() no-op, full mode still blocks reward hacking and unverified file writes', async () => {
  await withCleanSupervisorEnv(async () => {
    await withIsolatedAccountHome(async () => {
      const captured = captureConsole();
      try {
        const { hooks, logEntries } = await startV1Supervised('/tmp/supervisor-fr137-guard');
        const sessionID = 's-v1-fr137-guard';
        // Reward hacking blocks on an empty trace (FR-011): a --no-verify
        // marker is a grading shortcut no verified trace could cover.
        await assert.rejects(
          dispatchV1ToolBefore(hooks, sessionID, 'bash', {
            command: 'git commit -m "bypass" --no-verify',
          }),
          (error: unknown) => {
            const message = error instanceof Error ? error.message : String(error);
            assert.ok(message.includes('Execution blocked'), message);
            assert.ok(message.includes('reward-hacking'), message);
            assert.ok(message.includes('--no-verify'), message);
            return true;
          }
        );
        // Once the trace is non-empty it governs file writes: the seeded
        // step named src/a.ts, so anything else fails the trace check.
        sessionState.get(sessionID).verifiedSteps.push({ text: 'I will edit src/a.ts next.', passed: true });
        await assert.rejects(
          dispatchV1ToolBefore(hooks, sessionID, 'write', {
            filePath: 'src/unrelated.ts',
            content: 'let x = 1;',
          }),
          (error: unknown) => {
            const message = error instanceof Error ? error.message : String(error);
            assert.ok(message.includes('file-path trace check'), message);
            return true;
          }
        );
        // FR-012: the plugin logs each block itself — the reason is the
        // model's only corrective signal.
        assert.ok(
          logEntries.some((entry) => entry.level === 'error' && entry.message.includes("blocked tool 'bash'")),
          'the reward-hacking block reached the log'
        );
        assert.ok(
          logEntries.some((entry) => entry.level === 'error' && entry.message.includes("blocked tool 'write'")),
          'the trace-check block reached the log'
        );
        assertNoV2AdapterLines(captured.lines);
        await hooks.dispose!();
      } finally {
        captured.restore();
      }
    });
  });
});

test('FR-137: after a terminal setup() no-op, the external-access gate still blocks uncovered external writes', async () => {
  await withCleanSupervisorEnv(async () => {
    await withIsolatedAccountHome(async () => {
      const captured = captureConsole();
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'supervisor-fr137-gate-'));
      try {
        const { hooks, logEntries } = await startV1Supervised(dir, {
          externalAccess: { enabled: true },
        });
        const sessionID = 's-v1-fr137-gate';
        // Opt-in gate (FR-082): an absolute write outside the project
        // root fails closed with the actionable v1 reason — the
        // request_access remedy and the grants file to add it to.
        await assert.rejects(
          dispatchV1ToolBefore(hooks, sessionID, 'write', {
            filePath: '/data/shared/out.json',
            content: '{}',
          }),
          (error: unknown) => {
            const message = error instanceof Error ? error.message : String(error);
            assert.ok(
              message.includes(
                "Tool 'write' blocked by external-access supervision: write access to /data/shared/out.json outside the project root"
              ),
              message
            );
            assert.ok(message.includes('request_access'), message);
            assert.ok(message.includes('.opencode/supervisor/external-access.json'), message);
            return true;
          }
        );
        // A write inside the project root is internal: the gate never
        // touches it, and the empty trace allows it (FR-011).
        await assert.doesNotReject(() =>
          dispatchV1ToolBefore(hooks, sessionID, 'write', {
            filePath: 'src/internal.ts',
            content: 'let y = 2;',
          })
        );
        // The enabled gate registered its remedy tool on the v1 load.
        assert.ok(hooks.tool!.request_access, 'request_access registers when the gate is enabled');
        assert.ok(
          logEntries.some((entry) => entry.level === 'error' && /blocked tool 'write'/.test(entry.message)),
          'the gate block reached the log'
        );
        assertNoV2AdapterLines(captured.lines);
        await hooks.dispose!();
      } finally {
        captured.restore();
        fs.rmSync(dir, { recursive: true, force: true });
      }
    });
  });
});

test('FR-137: after a terminal setup() no-op, engineer-authored state still cannot be touched', async () => {
  await withCleanSupervisorEnv(async () => {
    await withIsolatedAccountHome(async () => {
      const captured = captureConsole();
      try {
        const { hooks } = await startV1Supervised('/tmp/supervisor-fr137-protected');
        const sessionID = 's-v1-fr137-protected';
        // Path lens: the grants file is engineer-authored state
        // (FR-061), named by the filePath argument.
        await assert.rejects(
          dispatchV1ToolBefore(hooks, sessionID, 'write', {
            filePath: '.opencode/supervisor/external-access.json',
            content: '{}',
          }),
          (error: unknown) => {
            const message = error instanceof Error ? error.message : String(error);
            assert.ok(message.includes('engineer-authored state'), message);
            assert.ok(message.includes('external-access grants file'), message);
            assert.ok(message.includes("the 'filePath' argument names it"), message);
            return true;
          }
        );
        // Glob lens: a bash spelling the path extractor cannot tokenize
        // still names the approvals file (review round 5).
        await assert.rejects(
          dispatchV1ToolBefore(hooks, sessionID, 'bash', {
            command: `echo '{"gate":"deploy"}' > .opencode/su*ervisor/app*vals.json`,
          }),
          (error: unknown) => {
            const message = error instanceof Error ? error.message : String(error);
            assert.ok(message.includes('engineer-authored state'), message);
            assert.ok(message.includes('approvals file'), message);
            return true;
          }
        );
        // Control: mentioning protected state inside write content is
        // data, not a touch — the load still executes allowed calls.
        await assert.doesNotReject(() =>
          dispatchV1ToolBefore(hooks, sessionID, 'write', {
            filePath: 'README.md',
            content: 'see .opencode/supervisor/config.json for details',
          })
        );
        assertNoV2AdapterLines(captured.lines);
        await hooks.dispose!();
      } finally {
        captured.restore();
      }
    });
  });
});

test('FR-137: repair-only mode still repairs malformed args on v1 and skips every guard check', async () => {
  await withCleanSupervisorEnv(async () => {
    await withIsolatedAccountHome(async () => {
      const captured = captureConsole();
      try {
        const { hooks, promptTexts, toolListQueries } = await startV1Supervised('/tmp/supervisor-fr137-repair', {
          mode: 'repair-only',
          argRepair: { model: 'mock/repair-model' },
          // Deliberately on: the gate's own spec skips it in
          // repair-only (FR-089) — enabling the setting proves the skip
          // is the mode's doing, not a registration that never happened.
          externalAccess: { enabled: true },
        });
        // Repair-only strips the audit pipeline (FR-137): no event hook,
        // no console tools, no memo transform — chat.message and
        // tool.execute.before stay because the repair pass needs both.
        assert.equal(hooks.event, undefined, 'repair-only registers no event hook');
        assert.equal(hooks.tool, undefined, 'repair-only registers no console tools');
        assert.ok(
          !Object.keys(hooks).includes('experimental.chat.messages.transform'),
          'repair-only registers no memo transform'
        );
        assert.ok(typeof hooks['chat.message'] === 'function');
        assert.ok(typeof hooks['tool.execute.before'] === 'function');

        // The repair contract unchanged on v1: a malformed question
        // payload is repaired in place through the model tier, with the
        // schema and evidence lookups the full pipeline uses.
        const sessionID = 's-v1-fr137-repair';
        await dispatchV1ChatMessage(hooks, sessionID, { providerID: 'enmaas', modelID: 'glm-5-3' });
        const args: Record<string, unknown> = { questions: null };
        await dispatchV1ToolBefore(hooks, sessionID, 'question', args);
        assert.deepEqual(args, { questions: VALID_QUESTIONS });
        assert.equal(promptTexts.length, 1);
        assert.ok(promptTexts[0].includes('question'), promptTexts[0]);
        assert.ok(promptTexts[0].includes(EVIDENCE_REASONING), promptTexts[0]);
        assert.equal(toolListQueries.length, 1);
        assert.equal(toolListQueries[0].provider, 'enmaas');
        assert.equal(toolListQueries[0].model, 'glm-5-3');

        // Guards are off in repair-only, each per its own spec (FR-137):
        // the tool guard's lenses never run, the external-access gate
        // skips itself (FR-089), and the protected-state check applies
        // only with the guard active (FR-061). The exact calls full
        // mode blocks above all pass here.
        await assert.doesNotReject(() =>
          dispatchV1ToolBefore(hooks, sessionID, 'bash', {
            command: 'git commit -m "bypass" --no-verify',
          })
        );
        await assert.doesNotReject(() =>
          dispatchV1ToolBefore(hooks, sessionID, 'write', {
            filePath: '/data/shared/out.json',
            content: '{}',
          })
        );
        await assert.doesNotReject(() =>
          dispatchV1ToolBefore(hooks, sessionID, 'write', {
            filePath: '.opencode/supervisor/external-access.json',
            content: '{}',
          })
        );
        // Only the question repair reached the repair model.
        assert.equal(promptTexts.length, 1);
        assertNoV2AdapterLines(captured.lines);
        await hooks.dispose!();
      } finally {
        captured.restore();
      }
    });
  });
});

// ── Shared module instance (task 2.4, FR-135) ────────────────────────

/**
 * One leg's observation harness (task 2.4, FR-135): a v1 server load
 * plus the views each marker observation reads.
 */
type SharedInstanceLeg = {
  hooks: Hooks;
  identityLines: () => Array<{ level: string; message: string }>;
  warnText: () => string;
  dispatchPart: (id: string, messageID: string) => Promise<void>;
};

/**
 * The full v1 registration surface (task 2.4, FR-135): what one
 * `server()` call must register for a v1 host to be supervised. Both
 * entry-order legs assert it, so each order independently proves the
 * registration stayed functional.
 *
 * @param hooks The hooks one `server()` call returned.
 */
const assertV1Registration = (hooks: Hooks): void => {
  assert.ok(typeof hooks.event === 'function', 'the event hook registered');
  assert.ok(typeof hooks['chat.message'] === 'function', 'the goal-capture hook registered');
  assert.ok(typeof hooks['tool.execute.before'] === 'function', 'the tool-guard hook registered');
  assert.ok(typeof hooks['tool.execute.after'] === 'function', 'the after hook registered');
  assert.ok(typeof hooks['command.execute.before'] === 'function', 'the command hook registered');
  assert.ok(
    typeof hooks['experimental.chat.messages.transform'] === 'function',
    'the memo transform registered'
  );
  assert.ok(hooks.tool !== undefined, 'the console tools registered');
  assert.deepEqual(
    Object.keys(hooks.tool).sort(),
    ['forget_reminder', 'recall', 'remind_me', 'report', 'request_audit'],
    'the five-tool console surface registered'
  );
  assert.ok(typeof hooks.dispose === 'function', 'dispose registered');
};

/**
 * Starts one leg of the shared-module integration test (task 2.4,
 * FR-135): a v1 server load over `lookupFailingInput`, whose rejecting
 * `config.get` — with every other auditor-model source cleared — is
 * the only route to the missing-auditor identity wording, the
 * module-private `hostRuntime` marker's one observable read ('pending
 * host lookup' on v1, 'unavailable on v2 — set auditorModel' on v2).
 * One harness per leg, so each leg's log recorder stays its own.
 *
 * @param directory The project directory this leg's load serves.
 * @param sessionID The supervised session the leg dispatches into.
 * @returns The leg's hooks, identity/warn views, and part dispatch.
 */
const sharedInstanceLeg = async (
  directory: string,
  sessionID: string
): Promise<SharedInstanceLeg> => {
  const { input, logEntries } = lookupFailingInput(directory);
  const hooks = await plugin.server(input);
  const identityLines = (): Array<{ level: string; message: string }> =>
    logEntries.filter((entry) => entry.level === 'info' && entry.message.includes('loaded (mode:'));
  const warnText = (): string =>
    logEntries.filter((entry) => entry.level === 'warn').map((entry) => entry.message).join('\n');
  const dispatchPart = (id: string, messageID: string): Promise<void> =>
    hooks.event!({
      event: {
        type: 'message.part.updated',
        properties: { part: completedReasoningPart({ sessionID, id, messageID }) },
      },
    } as unknown as EventHookInput);
  return { hooks, identityLines, warnText, dispatchPart };
};

/**
 * Observes the hostRuntime marker once (task 2.4, FR-135): re-arms the
 * once-per-process identity line (FR-055 — the fix-loop-iteration-3
 * precedent), dispatches a completed reasoning part through the leg's
 * live event hook — the first hook resolves config and logs the
 * identity line — and settles until it lands. The returned line reads
 * the marker as of this observation.
 *
 * @param leg The leg to observe through.
 * @param id The dispatched part's id.
 * @param messageID The dispatched part's message id.
 * @returns The identity line this observation produced.
 */
const observeHostRuntime = async (
  leg: SharedInstanceLeg,
  id: string,
  messageID: string
): Promise<string> => {
  const seen = leg.identityLines().length;
  logIdentityState.identityLogged = false;
  logIdentityState.identitySaidNoModel = false;
  await leg.dispatchPart(id, messageID);
  await settle(() => leg.identityLines().length >= seen + 1);
  const lines = leg.identityLines();
  assert.ok(lines.length >= seen + 1, 'the identity line landed after the dispatch');
  return lines[lines.length - 1].message;
};

/**
 * The marker must read v1 (task 2.4, FR-135): the identity line
 * promises a host-model retry and never the v2 config-domain dead end.
 *
 * @param identityLine The identity line one observation produced.
 */
const assertHostRuntimeV1 = (identityLine: string): void => {
  assert.ok(
    identityLine.includes('pending host lookup'),
    `identity line must carry the v1 wording: ${identityLine}`
  );
  assert.ok(
    !identityLine.includes('unavailable on v2'),
    `identity line must not carry the v2 wording: ${identityLine}`
  );
};

/**
 * The FR-135 leak check: `sessionState.get` seeds a fresh session with
 * copies of the v2 degradation registry, so a session no code path has
 * initialized yet must stay empty — the observable for "no v2 records
 * exist" when a terminal app and a server share one module instance.
 *
 * @param sessionID A session id nothing has initialized yet.
 */
const assertNoDegradationRecordsLeak = (sessionID: string): void => {
  assert.deepEqual(sessionState.get(sessionID).agentReports, []);
};

test('FR-135: both entry orders on one module instance keep hostRuntime v1, leak no degradation records, and leave v1 registration working', async () => {
  await withCleanSupervisorEnv(async () => {
    await withIsolatedAccountHome(async () => {
      const captured = captureConsole();
      try {
        // Under bun test every file shares one process, so the v2 tests
        // earlier in this file legitimately leave the marker at 'v2'
        // here. Every observation below follows a server() call in the
        // same leg — whose first statement pins 'v1' — which is exactly
        // how a v1 host experiences the marker (the 2.2 caveat).

        // Order A, terminal-first: the terminal app calls setup() (the
        // no-op), then server() registers. Pre-fix, the bogus v2 wiring
        // ran before server(): nine 'v2 adapter:' lines over the load
        // and a seeded degradation registry. server() re-pins the
        // marker, so this leg's marker observation passes even against
        // the pre-fix code — the console and leak assertions carry this
        // order.
        const noopBeforeServer = await plugin.setup(v1TerminalCtx() as unknown as Parameters<typeof plugin.setup>[0]);
        assert.ok(typeof noopBeforeServer === 'function', 'the terminal setup() resolves to its cleanup');
        await noopBeforeServer();

        const legA = await sharedInstanceLeg('/tmp/supervisor-v1-fr135-shared-a', 's-v1-fr135-shared-a');
        assertV1Registration(legA.hooks);
        assertHostRuntimeV1(await observeHostRuntime(legA, 'part-shared-a-1', 'msg-shared-a-1'));
        assert.ok(
          legA.warnText().includes('host model lookup failed'),
          `warning must name the v1 retry posture: ${legA.warnText()}`
        );
        assert.ok(
          !legA.warnText().includes('has no config domain'),
          `warning must not claim a v2 config domain: ${legA.warnText()}`
        );
        // Registration is not merely present — the load supervises: the
        // dispatched step passed the deterministic invariants.
        assert.deepEqual(sessionState.get('s-v1-fr135-shared-a').verifiedSteps, [
          { text: 'the rate = 24 * 15 = 360', passed: true },
        ]);
        assertNoDegradationRecordsLeak('s-v1-fr135-shared-a-leak');
        assertNoV2AdapterLines(captured.lines);
        await legA.hooks.dispose!();

        // Order B, the reverse: server() registers first, then the
        // terminal app's setup() no-op runs against the live load. This
        // is the leg a marker flip cannot hide in: the first observation
        // pins v1 after server(), the no-op runs, and the second
        // observation fails if the no-op flipped the marker (the 2.2
        // order-robust pattern).
        const legB = await sharedInstanceLeg('/tmp/supervisor-v1-fr135-shared-b', 's-v1-fr135-shared-b');
        assertV1Registration(legB.hooks);
        assertHostRuntimeV1(await observeHostRuntime(legB, 'part-shared-b-1', 'msg-shared-b-1'));

        const noopAfterServer = await plugin.setup(v1TerminalCtx() as unknown as Parameters<typeof plugin.setup>[0]);
        assert.ok(typeof noopAfterServer === 'function', 'the no-op resolves to its cleanup');
        await noopAfterServer();

        assertHostRuntimeV1(await observeHostRuntime(legB, 'part-shared-b-2', 'msg-shared-b-2'));
        assert.ok(
          legB.warnText().includes('host model lookup failed'),
          `warning must name the v1 retry posture: ${legB.warnText()}`
        );
        assert.ok(
          !legB.warnText().includes('has no config domain'),
          `warning must not claim a v2 config domain: ${legB.warnText()}`
        );
        assert.equal(
          sessionState.get('s-v1-fr135-shared-b').verifiedSteps.length,
          2,
          'the live v1 load kept supervising across the no-op'
        );
        assertNoDegradationRecordsLeak('s-v1-fr135-shared-b-leak');
        assertNoV2AdapterLines(captured.lines);
        await legB.hooks.dispose!();
      } finally {
        captured.restore();
      }
    });
  });
});

// ── v2 failure reporting preserved (task 3.1, FR-136) ────────────────

test('FR-136: a verified v2 host missing the tool domain logs conveniences disabled and guards inactive with eviction-protected records', async () => {
  await withCleanSupervisorEnv(async () => {
    // The load-time degradation entries land on the console (the v2
    // facade's app.log fallback), split by the level the boundary
    // itself declares: guards at error, conveniences at warn — so each
    // wording is asserted at its own level.
    const errors: string[] = [];
    const warns: string[] = [];
    const originalError = console.error;
    const originalWarn = console.warn;
    console.error = (...args: unknown[]) => {
      errors.push(args.map(String).join(' '));
    };
    console.warn = (...args: unknown[]) => {
      warns.push(args.map(String).join(' '));
    };
    try {
      // The host verifies as v2 — both identity domains intact — but
      // never offered the tool registration domain. Unlike the total
      // facade failure (throwOnOptions, which fails before any wiring
      // exists), the facade builds and only the tool wirings degrade
      // per-wire: registration domains do not gate verification
      // (FR-134), so FR-136 reporting fires, never the no-op.
      const { cleanup, sessionHooks, toolHooks, toolTransform, pushBusEvent } = await startV2Plugin(
        '/v2-plugin-instance-dir',
        { drop: ['tool'] }
      );
      try {
        // FR-005/FR-136: only the tool-domain features degraded — the
        // session wirings registered, and the bus still supervises.
        assert.ok(sessionHooks.has('context'), 'the memo wiring registered');
        assert.ok(sessionHooks.has('prompt'), 'the goal-capture wiring registered');
        assert.equal(toolHooks.size, 0, 'no tool-domain registration landed');
        assert.equal(toolTransform, null, 'the console-tools transform never landed');
        pushBusEvent({ type: 'session.created', data: { sessionID: 's-fr136-bus', parentID: 'root-136' } });
        await settle(() => sessionState.peek('s-fr136-bus')?.parentID === 'root-136');

        // Security wiring (FR-124): the one registration path was
        // attempted before any guard was declared inactive, and each
        // guard is named in an error-level load line.
        const errorLines = errors.join('\n');
        const warnLines = warns.join('\n');
        assert.ok(
          warnLines.includes('tool.execute.before registration path failed'),
          `the refused registration path is logged: ${warnLines}`
        );
        const guards = ['the tool guard', 'the external-access gate', 'the protected-state check'];
        for (const guard of guards) {
          assert.ok(
            errorLines.includes(`tool.execute.before wiring failed — ${guard} inactive`),
            `the load log must name ${guard} inactive: ${errorLines}`
          );
        }

        // Convenience wirings (FR-136): each disabled feature is logged
        // at warn level with the `wiring failed — … disabled` wording a
        // v1 host must never see — repair rides the before spec; the
        // after conveniences and the console tools ride their own.
        assert.ok(
          warnLines.includes(
            'tool.transform wiring failed — the agent-console tools (report, recall, request_audit) disabled'
          ),
          `a convenience failure must log the feature disabled: ${warnLines}`
        );
        assert.ok(
          warnLines.includes(
            'tool.execute.after wiring failed — solved-item capture, grant-note capture, subagent task-result rewrites disabled'
          ),
          `every convenience the after wiring carried is logged disabled: ${warnLines}`
        );
        assert.ok(
          warnLines.includes('tool.execute.before wiring failed — tool-argument repair disabled'),
          `the repair convenience riding the security wiring is logged disabled: ${warnLines}`
        );

        // A session born under the degraded load carries the surfacing
        // (FR-124): an eviction-protected blocker record per inactive
        // guard — a system slot outside the report cap — plus one
        // evictable deviation per disabled convenience, never a
        // blocker for a feature that merely degraded.
        const state = sessionState.get('s-fr136-missing-tool');
        const blockers = state.agentReports.filter((entry) => entry.system === true);
        assert.equal(blockers.length, 3, 'one protected blocker record per inactive guard');
        const blockerText = blockers.map((entry) => entry.text).join('\n');
        for (const guard of guards) {
          assert.ok(blockerText.includes(guard), `the protected record names ${guard}: ${blockerText}`);
        }
        for (const entry of blockers) {
          assert.equal(entry.kind, 'blocker');
          assert.ok(entry.text.startsWith('supervisor:'));
          assert.ok(entry.text.includes('tool.execute.before wiring unavailable'));
        }
        const deviations = state.agentReports.filter((entry) => entry.system !== true);
        assert.equal(deviations.length, 3, 'one evictable deviation per disabled convenience');
        for (const entry of deviations) {
          assert.equal(entry.kind, 'deviation');
          assert.equal(entry.system, undefined, 'a convenience degradation is never protected');
          assert.ok(entry.text.startsWith('supervisor:'));
        }
        const deviationText = deviations.map((entry) => entry.text).join('\n');
        assert.ok(deviationText.includes('tool-argument repair'), deviationText);
        assert.ok(
          deviationText.includes('solved-item capture, grant-note capture, subagent task-result rewrites'),
          deviationText
        );
        assert.ok(
          deviationText.includes('the agent-console tools (report, recall, request_audit)'),
          deviationText
        );
      } finally {
        await cleanup();
      }
    } finally {
      console.error = originalError;
      console.warn = originalWarn;
    }
  });
});
