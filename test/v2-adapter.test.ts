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
 * records a deviation without faking a guard notice, a total facade
 * failure records the full manifest and still resolves, a registered
 * check fails closed, and an agent-report flood never evicts the
 * protected notices.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import plugin, {
  logIdentityState,
  sessionState,
  sharedSupervisorState,
  translateV2Messages,
  v2ContextToStanding,
  v2EventToV1Event,
  v2PromptToV1Calls,
  windowV2SessionMessages,
} from '../index.ts';
import { withCleanSupervisorEnv } from './mocks.ts';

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
  /** ctx domains to omit entirely ('event', 'location') — the host never offered them. */
  readonly drop?: readonly string[];
  /** tool.hook names whose registration throws — the host refused them. */
  readonly failToolHooks?: readonly string[];
};

/**
 * Minimal v2 host context (task 2.4): the domains `setup` touches for
 * this scenario — location, options, the bus subscription, and the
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
  // readable: dropping a domain is the host never offering it.
  for (const domain of faults.drop ?? []) {
    delete (ctx as unknown as Record<string, unknown>)[domain];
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

test('FR-124: a total facade failure records the full wiring manifest and setup still resolves', async () => {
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
      // ctx.location missing: the facade build throws before any wiring
      // exists and the mode is unknowable — the manifest must record
      // guards included, and setup must resolve (never interrupt).
      const { cleanup, sessionHooks, toolHooks } = await startV2Plugin('/v2-plugin-instance-dir', {
        drop: ['location'],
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
      // The bootstrap logger carried the load-time entries to the console.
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
