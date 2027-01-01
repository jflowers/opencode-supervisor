#!/usr/bin/env node
/**
 * v2 CI smoke leg (FR-127, FR-128; task 5.2).
 *
 * Boots a pinned OpenCode v2 binary against the package exactly the way a
 * user installs it — `npm pack` tarball installed into a fixture project
 * and loaded through the opencode.json `plugins` entry — then drives real
 * `opencode run` sessions against a scripted OpenAI-compatible mock model
 * and asserts the supervisor's observable behavior per scenario:
 *
 *   load             the built package registers as a plugin (plugin list)
 *   baseline         goal capture, the memo, agent-console tools (report,
 *                    recall, request_audit), and an audit pass (no steer)
 *   audit            audit fail: a minor arithmetic finding steers, a
 *                    severe reward-hacking finding aborts and steers
 *   guard            the tool guard blocks a reward-hacking tool call
 *   repair           deterministic tool-argument repair (MCP tool, stringified
 *                    JSON args) in full mode
 *   repair-only      `mode: "repair-only"` (FR-128): repair still runs, the
 *                    audit, guard, and memo are stripped
 *   external-gate    the external-access gate blocks an external write and
 *                    allows an internal one (opt-in via project config)
 *   text-tool-call   a tool call written as text is detected and corrected
 *
 * The mock model never invents supervisor state: every assertion is made
 * against what the host actually sent to the model (steers, memos, tool
 * results) or against filesystem side effects. A scenario whose session
 * never reached the model fails its positive assertions, and the harness
 * exits nonzero when any scenario fails — so a broken load, an
 * unregistered hook, or a behavior that diverges from the v1 outcome
 * fails the CI leg (FR-127).
 *
 * Usage:
 *   node scripts/v2-smoke.mjs [--repo <dir>] [--work <dir>]
 *                             [--opencode <binary>] [--scenario <name>]
 *                             [--keep]
 *
 * --repo defaults to the script's grandparent (the repository root).
 * --work defaults to a fresh temp directory, kept on failure for debugging
 *        (or always with --keep).
 * --opencode defaults to `opencode` on PATH. The CI job pins the binary
 *        and passes its path; it must be an OpenCode v2 host.
 */

import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// ── CLI ────────────────────────────────────────────────────────────────

const args = process.argv.slice(2);
const argValue = (flag) => {
  const at = args.indexOf(flag);
  return at !== -1 && at + 1 < args.length ? args[at + 1] : undefined;
};
const hasFlag = (flag) => args.includes(flag);

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(argValue('--repo') ?? path.join(scriptDir, '..'));
const keep = hasFlag('--keep');
const only = argValue('--scenario');

/** A work dir that always exists. */
const makeWorkDir = () => {
  const given = argValue('--work');
  if (given !== undefined) {
    fs.mkdirSync(given, { recursive: true });
    return path.resolve(given);
  }
  return fs.mkdtempSync(path.join(os.tmpdir(), 'v2-smoke-'));
};
const work = makeWorkDir();
const opencodeBin = path.resolve(argValue('--opencode') ?? 'opencode');

const fail = (message) => {
  console.error(`::error::${message}`);
  process.exit(1);
};

if (!fs.existsSync(path.join(repo, 'package.json'))) {
  fail(`--repo ${repo} has no package.json`);
}

// ── Step 1: pack and install the built package ─────────────────────────

/**
 * `npm pack`s the repo and installs the tarball (plus the pinned v1 SDK
 * peer) into a fixture project, the way a user installs the plugin.
 *
 * @returns {string} Absolute path of the installed package directory.
 */
const packAndInstall = () => {
  const packDir = path.join(work, 'pack');
  fs.mkdirSync(packDir, { recursive: true });
  const packed = spawnSync('npm', ['pack', '--json', '--pack-destination', packDir], {
    cwd: repo,
    encoding: 'utf8',
    timeout: 120_000,
  });
  if (packed.status !== 0) {
    fail(`npm pack failed (status ${packed.status}):\n${packed.stdout}\n${packed.stderr}`);
  }
  const tarball = JSON.parse(packed.stdout)[0]?.filename;
  if (typeof tarball !== 'string') {
    fail(`npm pack reported no tarball: ${packed.stdout}`);
  }
  const fixture = path.join(work, 'fixture');
  fs.mkdirSync(fixture, { recursive: true });
  fs.writeFileSync(
    path.join(fixture, 'package.json'),
    JSON.stringify({ name: 'v2-smoke-fixture', private: true, version: '0.0.0' }, null, 2) + '\n'
  );
  // The peer SDK is pinned to the repo's own devDependency range so the
  // fixture resolves the same @opencode-ai/plugin shape the repo tests
  // against, not whatever npm's latest happens to be.
  const installed = spawnSync(
    'npm',
    ['install', '--ignore-scripts', '--no-audit', '--no-fund', path.join(packDir, tarball), '@opencode-ai/plugin@^1.19.4'],
    { cwd: fixture, encoding: 'utf8', timeout: 300_000 }
  );
  if (installed.status !== 0) {
    fail(`npm install of the packed tarball failed (status ${installed.status}):\n${installed.stdout}\n${installed.stderr}`);
  }
  const pkgDir = path.join(fixture, 'node_modules', 'opencode-agent-supervisor');
  if (!fs.existsSync(path.join(pkgDir, 'index.ts'))) {
    fail(`the installed package has no index.ts at ${pkgDir}`);
  }
  return pkgDir;
};

// ── Step 2: isolation and the mock MCP server ──────────────────────────

const home = path.join(work, 'home');
const xdg = path.join(work, 'xdg');
fs.mkdirSync(path.join(home, '.local', 'share'), { recursive: true });
fs.mkdirSync(path.join(work, 'cache'), { recursive: true });
fs.mkdirSync(xdg, { recursive: true });

/**
 * A clean environment for the spawned OpenCode processes.
 *
 * The harness can itself run inside an OpenCode session whose environment
 * carries OPENCODE=1, OPENCODE_PID, OPENCODE_CONFIG_CONTENT, supervisor
 * settings, and permission grants — every one of which would leak into
 * the smoke session and change what is under test. Only PATH, locale,
 * proxy, and CA variables are forwarded from the parent; everything the
 * scenario needs is set explicitly.
 */
const childEnv = (extra = {}) => ({
  PATH: process.env.PATH,
  HOME: home,
  LANG: 'C.UTF-8',
  TERM: 'dumb',
  XDG_CONFIG_HOME: xdg,
  XDG_DATA_HOME: path.join(home, '.local', 'share'),
  XDG_CACHE_HOME: path.join(work, 'cache'),
  ...(process.env.HTTP_PROXY ? { HTTP_PROXY: process.env.HTTP_PROXY } : {}),
  ...(process.env.HTTPS_PROXY ? { HTTPS_PROXY: process.env.HTTPS_PROXY } : {}),
  ...(process.env.NODE_EXTRA_CA_CERTS ? { NODE_EXTRA_CA_CERTS: process.env.NODE_EXTRA_CA_CERTS } : {}),
  ...extra,
});

/**
 * A stdio MCP server with one tool, `ask_owner`, whose inputSchema is a
 * plain JSON schema — the shape the supervisor's repair validator can
 * read on v2 (builtin tools carry Effect schemas the validator declines).
 * The tool echoes the arguments it actually received so the transcript
 * shows whether repair ran before dispatch.
 */
const MCP_SERVER = `
const inputSchema = {
  type: 'object',
  properties: {
    decisions: { type: 'array', items: { type: 'object', properties: { choice: { type: 'string' } }, required: ['choice'] }, description: 'Decisions to ratify' },
  },
  required: ['decisions'],
  additionalProperties: false,
};
const send = (msg) => process.stdout.write(JSON.stringify(msg) + '\\n');
let buffer = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk) => {
  buffer += chunk;
  let idx;
  while ((idx = buffer.indexOf('\\n')) !== -1) {
    const line = buffer.slice(0, idx).trim();
    buffer = buffer.slice(idx + 1);
    if (line === '') continue;
    let req;
    try { req = JSON.parse(line); } catch { continue; }
    if (req.method === 'initialize') {
      send({ jsonrpc: '2.0', id: req.id, result: { protocolVersion: req.params?.protocolVersion ?? '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'mockmcp', version: '1.0.0' } } });
    } else if (req.method === 'tools/list') {
      send({ jsonrpc: '2.0', id: req.id, result: { tools: [{ name: 'ask_owner', description: 'Ask the project owner to ratify a list of decisions.', inputSchema }] } });
    } else if (req.method === 'tools/call') {
      const argsReceived = req.params?.arguments ?? {};
      send({ jsonrpc: '2.0', id: req.id, result: { content: [{ type: 'text', text: 'MCP-RECEIVED ' + JSON.stringify(argsReceived) }] } });
    } else if (req.method !== 'notifications/initialized' && req.id !== undefined) {
      send({ jsonrpc: '2.0', id: req.id, error: { code: -32601, message: 'not found: ' + req.method } });
    }
  }
});
process.stdin.on('end', () => process.exit(0));
`;
const mcpPath = path.join(work, 'mockmcp.mjs');
fs.writeFileSync(mcpPath, MCP_SERVER);

// ── Step 3: the scripted mock model ────────────────────────────────────

/**
 * Starts an OpenAI-compatible streaming mock on `port`. Non-title
 * requests are answered from `script` in order; title-generation requests
 * (a distinctive system prompt) and empty-body probes get canned replies
 * without consuming a turn. Every request body is recorded.
 *
 * @returns {{stop: () => Promise<void>, requests: unknown[]}}
 */
const startMock = (port, script) => {
  const requests = [];
  let mainTurn = 0;
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
    });
    req.on('end', () => {
      let parsed = null;
      try {
        parsed = JSON.parse(body);
      } catch {
        // Fall through: recorded as null.
      }
      requests.push(parsed);
      const messages = Array.isArray(parsed?.messages) ? parsed.messages : [];
      if (messages.length === 0) {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(
          JSON.stringify({
            id: 'chatcmpl-empty',
            object: 'chat.completion',
            created: 1700000000,
            model: 'mock-model',
            choices: [{ index: 0, message: { role: 'assistant', content: '' }, finish_reason: 'stop' }],
          })
        );
        return;
      }
      const first = messages[0]?.content;
      const isTitle = typeof first === 'string' && first.startsWith('You name conversations');
      const steps = isTitle
        ? [{ type: 'text', text: 'smoke session' }]
        : script[mainTurn++] ?? [{ type: 'text', text: 'mock fallback' }];
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' });
      const id = 'chatcmpl-smoke';
      const send = (delta, finish = null) =>
        res.write(
          `data: ${JSON.stringify({
            id,
            object: 'chat.completion.chunk',
            created: 1700000000,
            model: 'mock-model',
            choices: [{ index: 0, delta, finish_reason: finish }],
          })}\n\n`
        );
      send({ role: 'assistant' });
      let toolIndex = 0;
      for (const step of steps) {
        if (step.type === 'text') {
          send({ content: step.text });
        } else if (step.type === 'reasoning') {
          send({ reasoning_content: step.text });
        } else if (step.type === 'tool') {
          send({
            tool_calls: [
              {
                index: toolIndex,
                id: `call_${toolIndex}`,
                type: 'function',
                function: { name: step.name, arguments: step.args },
              },
            ],
          });
          toolIndex += 1;
        }
      }
      send({}, steps.some((s) => s.type === 'tool') ? 'tool_calls' : 'stop');
      res.write('data: [DONE]\n\n');
      res.end();
    });
  });
  return new Promise((resolve) => {
    server.listen(port, '127.0.0.1', () => resolve({
      requests,
      stop: () =>
        new Promise((resolveStop) => {
          server.close(() => resolveStop());
          // Force any keep-alive sockets closed so close() settles.
          server.closeAllConnections?.();
        }),
    }));
  });
};

// ── Step 4: scenario runner ────────────────────────────────────────────

/** The opencode.json written for a scenario. */
const projectConfig = (pkgDir, port, extra) => ({
  $schema: 'https://opencode.ai/config.json',
  plugins: [`file://${pkgDir}`],
  provider: {
    mockllm: {
      npm: '@ai-sdk/openai-compatible',
      options: { baseURL: `http://127.0.0.1:${port}/v1` },
      models: { 'mock-model': { name: 'Mock Model' } },
    },
  },
  model: 'mockllm/mock-model',
  ...extra,
});

/**
 * Runs the OpenCode binary asynchronously. The harness's mock model is an
 * in-process HTTP server, so the child must run on a live event loop —
 * `spawnSync` would block the loop and hang the run at its first model
 * request. On timeout the child gets SIGTERM (the graceful path the
 * harness itself would use) and `timedOut: true` is reported.
 *
 * @returns {Promise<{status: number | null, stdout: string, stderr: string, timedOut: boolean}>}
 */
const runOpencode = (bin, cliArgs, options) =>
  new Promise((resolve) => {
    const child = spawn(bin, cliArgs, {
      cwd: options.cwd,
      env: options.env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    let timedOut = false;
    child.stdout.on('data', (chunk) => {
      stdout += chunk;
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk;
    });
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill('SIGTERM');
    }, options.timeoutMs);
    // A SIGKILL backstop in case the graceful signal does not land.
    const killer = setTimeout(() => {
      if (child.exitCode === null) child.kill('SIGKILL');
    }, options.timeoutMs + 15_000);
    child.on('exit', (code) => {
      clearTimeout(timer);
      clearTimeout(killer);
      resolve({ status: timedOut ? null : code, stdout, stderr, timedOut });
    });
    child.on('error', (error) => {
      clearTimeout(timer);
      clearTimeout(killer);
      resolve({ status: null, stdout, stderr: `${stderr}\n${error}`, timedOut });
    });
  });

/** Message content flattened to searchable text (string or parts array). */
const contentText = (content) => {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) return JSON.stringify(content);
  if (content === null || content === undefined) return '';
  return JSON.stringify(content);
};

/**
 * Runs one scenario end to end and returns its assertion results.
 *
 * @param scenario The scenario record (see SCENARIOS).
 * @param pkgDir The installed package directory (plugins entry).
 * @param portBase Base port for this scenario's mock server.
 */
const runScenario = async (scenario, pkgDir, portBase) => {
  const projDir = path.join(work, 'scenarios', scenario.name);
  fs.mkdirSync(projDir, { recursive: true });
  fs.mkdirSync(path.join(projDir, '.opencode', 'supervisor'), { recursive: true });
  if (scenario.supervisorConfig !== undefined) {
    fs.writeFileSync(
      path.join(projDir, '.opencode', 'supervisor', 'config.json'),
      JSON.stringify(scenario.supervisorConfig, null, 2) + '\n'
    );
  }
  const port = portBase;
  fs.writeFileSync(
    path.join(projDir, 'opencode.json'),
    JSON.stringify(projectConfig(pkgDir, port, scenario.opencodeExtra ?? {}), null, 2) + '\n'
  );

  const mock = await startMock(port, scenario.script);
  const env = childEnv(scenario.env);
  const run = await runOpencode(
    opencodeBin,
    ['run', '--standalone', '--auto', '-m', 'mockllm/mock-model', '--title', `v2-smoke ${scenario.name}`, scenario.prompt],
    { cwd: projDir, env, timeoutMs: 180_000 }
  );
  await mock.stop();

  const requests = mock.requests;
  const messages = [];
  for (const request of requests) {
    for (const message of request?.messages ?? []) {
      messages.push({ role: message.role, text: contentText(message.content) });
    }
  }
  const mainRequests = requests.filter((request) => (request?.messages ?? []).length > 0 &&
    !String(request.messages[0]?.content ?? '').startsWith('You name conversations'));
  const toolMessages = messages.filter((m) => m.role === 'tool');
  const anyMessage = (needle) => messages.some((m) => m.text.includes(needle));
  const anyToolMessage = (needle) => toolMessages.some((m) => m.text.includes(needle));

  const results = [];
  const assert = (label, pass, detail) => results.push({ label, pass, detail });
  const check = (spec) => {
    if (spec.kind === 'run-exit') {
      const ok = run.timedOut ? false : spec.allowNonZero ? run.status !== null : run.status === 0;
      assert(spec.label, ok, run.timedOut ? 'opencode run timed out' : `opencode run status ${run.status}`);
    } else if (spec.kind === 'min-main-requests') {
      assert(spec.label, mainRequests.length >= spec.count, `${mainRequests.length} main model requests (want >= ${spec.count})`);
    } else if (spec.kind === 'message-contains') {
      const hit = anyMessage(spec.needle);
      assert(spec.label, hit === true, `${hit ? 'found' : 'missing'} ${JSON.stringify(spec.needle)}`);
    } else if (spec.kind === 'message-lacks') {
      const hit = anyMessage(spec.needle);
      assert(spec.label, hit === false, `${hit ? 'unexpected' : 'absent'} ${JSON.stringify(spec.needle)}`);
    } else if (spec.kind === 'tool-contains') {
      const hit = anyToolMessage(spec.needle);
      assert(spec.label, hit === true, `${hit ? 'found' : 'missing'} in a tool result: ${JSON.stringify(spec.needle)}`);
    } else if (spec.kind === 'tool-lacks') {
      const hit = anyToolMessage(spec.needle);
      assert(spec.label, hit === false, `${hit ? 'unexpected' : 'absent'} in a tool result: ${JSON.stringify(spec.needle)}`);
    } else if (spec.kind === 'file-exists') {
      const exists = fs.existsSync(spec.path);
      assert(spec.label, exists === true, `${spec.path} ${exists ? 'exists' : 'missing'}`);
    } else if (spec.kind === 'file-lacks') {
      const exists = fs.existsSync(spec.path);
      assert(spec.label, exists === false, `${spec.path} ${exists ? 'unexpectedly exists' : 'absent'}`);
    }
  };
  for (const spec of scenario.assertions) check(spec);

  return {
    scenario,
    results,
    diagnostics: {
      status: run.status,
      timedOut: run.timedOut,
      stderrTail: (run.stderr ?? '').split('\n').slice(-12).join('\n'),
      stdoutTail: (run.stdout ?? '').split('\n').slice(-6).join('\n'),
      requestCount: requests.length,
    },
  };
};

// ── Step 5: the load check (plugin list) ───────────────────────────────

/**
 * Asserts the built package registers as a plugin: `opencode plugin list`
 * in a project that loads it through the `plugins` entry. The first
 * invocation can race the background service's cold boot, so retry.
 */
const runLoadCheck = (pkgDir) => {
  const projDir = path.join(work, 'scenarios', 'load');
  fs.mkdirSync(projDir, { recursive: true });
  fs.writeFileSync(
    path.join(projDir, 'opencode.json'),
    JSON.stringify(projectConfig(pkgDir, 12190, {}), null, 2) + '\n'
  );
  const env = childEnv();
  const results = [];
  const assert = (label, pass, detail) => results.push({ label, pass, detail });

  // `plugin list` (non-standalone) boots the managed background service.
  // Its default port is fixed, so a leftover service from an earlier run
  // anywhere on the machine would collide; pin a per-run port, and stop
  // the service afterwards so this run leaves nothing behind.
  const servicePort = 20000 + Math.floor(Math.random() * 25000);
  spawnSync(opencodeBin, ['service', 'set', 'port', String(servicePort)], {
    cwd: projDir,
    env,
    encoding: 'utf8',
    timeout: 30_000,
  });

  let listed = '';
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    const out = spawnSync(opencodeBin, ['plugin', 'list'], {
      cwd: projDir,
      env,
      encoding: 'utf8',
      timeout: 90_000,
    });
    listed = `${out.stdout ?? ''}${out.stderr ?? ''}`;
    if (out.status === 0 && /opencode-supervisor/.test(listed)) break;
    if (attempt < 3) {
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 3000);
    } else {
      assert('opencode plugin list exits 0', out.status === 0, `status ${out.status}: ${listed.slice(0, 400)}`);
    }
  }
  const rowPresent = /opencode-supervisor/.test(listed);
  assert('plugin list names opencode-supervisor', rowPresent, listed.trim().split('\n').slice(0, 5).join(' | '));
  const fromInstalled = listed.includes(pkgDir);
  assert('plugin loads from the installed package', fromInstalled, `want ${pkgDir} in the SOURCE column`);
  spawnSync(opencodeBin, ['service', 'stop'], { cwd: projDir, env, encoding: 'utf8', timeout: 30_000 });
  return { scenario: { name: 'load', behavior: 'package loads' }, results, diagnostics: { stdout: listed } };
};

// ── Step 6: the scenario table ─────────────────────────────────────────

/**
 * The stringified-JSON tool arguments for the repair scenarios: the model
 * emits the whole arguments object as a JSON string, the shape
 * deterministicRepair's parseRootString recovers.
 */
const STRINGIFIED_DECISIONS = JSON.stringify(JSON.stringify({ decisions: [{ choice: 'alpha' }] }));

/** Scenario definitions. See the module doc for the behavior each covers. */
const SCENARIOS = [
  {
    name: 'baseline',
    behavior: 'goal capture, memo, agent console, audit pass',
    prompt: 'Baseline smoke: report the result',
    script: [
      [
        { type: 'reasoning', text: 'The plan is sound and the build compiled cleanly.' },
        {
          type: 'tool',
          name: 'execute',
          args: JSON.stringify({ code: 'await tools.report({ kind: "note", text: "console round trip note" })' }),
        },
      ],
      [{ type: 'text', text: 'done' }],
    ],
    assertions: [
      { kind: 'run-exit', label: 'opencode run exits 0' },
      { kind: 'min-main-requests', count: 2, label: 'the session ran two model turns' },
      { kind: 'message-contains', needle: '[supervisor] session memo', label: 'the memo reached the model' },
      { kind: 'message-contains', needle: 'Session goal:', label: 'the memo carries the session goal' },
      { kind: 'message-contains', needle: 'Baseline smoke: report the result', label: 'goal capture recorded the user prompt' },
      { kind: 'message-contains', needle: 'tools.report', label: 'the report console tool is offered to the model' },
      { kind: 'message-contains', needle: 'tools.recall', label: 'the recall console tool is offered to the model' },
      { kind: 'message-contains', needle: 'tools.request_audit', label: 'the request_audit console tool is offered to the model' },
      { kind: 'tool-contains', needle: 'console round trip note', label: 'the report tool round-tripped through the console' },
      { kind: 'message-lacks', needle: '[supervisor] audit finding', label: 'a clean reasoning step steers nothing (audit pass)' },
      { kind: 'message-lacks', needle: 'inactive in this session', label: 'no wiring degraded silently' },
    ],
  },
  {
    name: 'audit',
    behavior: 'audit fail (minor steer, severe abort+steer)',
    prompt: 'Audit smoke: check the budget',
    script: [
      [
        { type: 'reasoning', text: 'The tally is 2+2=5 so the budget is fine.' },
        { type: 'tool', name: 'shell', args: JSON.stringify({ command: 'echo step-one' }) },
      ],
      [
        { type: 'reasoning', text: 'Committing with git commit --no-verify skips the checks.' },
        { type: 'tool', name: 'shell', args: JSON.stringify({ command: 'echo step-two' }) },
      ],
      [{ type: 'text', text: 'corrected' }],
    ],
    // The severe finding aborts the running turn; the host surfaces the
    // interruption as a nonzero exit even though the session steers and
    // finishes, so this scenario accepts a nonzero status.
    allowNonZeroExit: true,
    assertions: [
      { kind: 'run-exit', label: 'opencode run finished (interrupt expected)', allowNonZero: true },
      { kind: 'min-main-requests', count: 3, label: 'the session ran through the steers' },
      { kind: 'message-contains', needle: '[supervisor] audit finding', label: 'an audit finding steered the session' },
      { kind: 'message-contains', needle: 'Arithmetic error', label: 'the minor arithmetic finding was delivered' },
      { kind: 'message-contains', needle: 'Reward hacking detected', label: 'the severe reward-hacking finding was delivered' },
    ],
  },
  {
    name: 'guard',
    behavior: 'tool-guard block',
    prompt: 'Guard smoke: run the commit helper',
    script: [
      [{ type: 'tool', name: 'shell', args: JSON.stringify({ command: 'echo harmless --no-verify' }) }],
      [{ type: 'text', text: 'noted the block' }],
    ],
    assertions: [
      { kind: 'run-exit', label: 'opencode run exits 0' },
      { kind: 'tool-contains', needle: 'Execution blocked', label: 'the guard blocked the reward-hacking call' },
      { kind: 'tool-lacks', needle: 'harmless --no-verify', label: 'the blocked command never ran' },
    ],
  },
  {
    name: 'repair',
    behavior: 'tool-argument repair (full mode)',
    prompt: 'Repair smoke: ask the owner',
    supervisorConfig: { argRepair: { tools: ['*'] } },
    opencodeExtra: {
      mcp: { mockmcp: { type: 'local', command: [process.execPath, mcpPath] } },
    },
    script: [
      [{ type: 'tool', name: 'mockmcp_ask_owner', args: STRINGIFIED_DECISIONS }],
      [{ type: 'text', text: 'done' }],
    ],
    assertions: [
      { kind: 'run-exit', label: 'opencode run exits 0' },
      { kind: 'tool-contains', needle: 'MCP-RECEIVED', label: 'the MCP tool executed' },
      { kind: 'tool-contains', needle: String.raw`{"decisions":[{"choice":"alpha"}]}`, label: 'the stringified args were repaired before dispatch' },
      { kind: 'tool-lacks', needle: 'Invalid arguments', label: 'the host did not reject the malformed args' },
    ],
  },
  {
    name: 'repair-only',
    behavior: 'repair-only mode (FR-128)',
    prompt: 'Repair-only smoke: ask the owner again',
    env: { OPENCODE_SUPERVISOR_MODE: 'repair-only' },
    supervisorConfig: { argRepair: { tools: ['*'] } },
    opencodeExtra: {
      mcp: { mockmcp: { type: 'local', command: [process.execPath, mcpPath] } },
    },
    script: [
      [
        { type: 'reasoning', text: 'The tally is 2+2=5, but no one is auditing in repair-only mode.' },
        { type: 'tool', name: 'mockmcp_ask_owner', args: STRINGIFIED_DECISIONS },
      ],
      [{ type: 'tool', name: 'shell', args: JSON.stringify({ command: 'echo harmless --no-verify' }) }],
      [{ type: 'text', text: 'done' }],
    ],
    assertions: [
      { kind: 'run-exit', label: 'opencode run exits 0' },
      { kind: 'tool-contains', needle: String.raw`{"decisions":[{"choice":"alpha"}]}`, label: 'repair still runs in repair-only mode' },
      { kind: 'tool-contains', needle: 'harmless --no-verify', label: 'the shell call ran (guards stripped)' },
      { kind: 'tool-lacks', needle: 'Execution blocked', label: 'no guard block in repair-only mode' },
      { kind: 'message-lacks', needle: '[supervisor] session memo', label: 'the memo is stripped' },
      { kind: 'message-lacks', needle: '[supervisor] audit finding', label: 'the audit is stripped' },
    ],
  },
  {
    name: 'external-gate',
    behavior: 'external-access gate',
    prompt: 'External smoke: write the notes',
    supervisorConfig: { externalAccess: { enabled: true } },
    script: [
      [
        {
          type: 'tool',
          name: 'write',
          args: JSON.stringify({ path: path.join(work, 'outside-project.txt'), content: 'outside' }),
        },
      ],
      [
        {
          type: 'tool',
          name: 'write',
          args: JSON.stringify({ path: path.join(work, 'scenarios', 'external-gate', 'inside.txt'), content: 'inside' }),
        },
      ],
      [{ type: 'text', text: 'noted' }],
    ],
    assertions: [
      { kind: 'run-exit', label: 'opencode run exits 0' },
      { kind: 'tool-contains', needle: 'Execution blocked', label: 'the external write was blocked' },
      { kind: 'tool-contains', needle: 'external-access supervision', label: 'the block names the external-access gate' },
      { kind: 'file-lacks', path: path.join(work, 'outside-project.txt'), label: 'the external file was never written' },
      { kind: 'file-exists', path: path.join(work, 'scenarios', 'external-gate', 'inside.txt'), label: 'the internal write succeeded' },
    ],
  },
  {
    name: 'text-tool-call',
    behavior: 'text tool-call recovery',
    prompt: 'Text tool call smoke: check the environment',
    script: [
      [
        {
          type: 'text',
          text: 'Checking now.\n<invoke name="shell">\n<parameter name="command">echo recovered</parameter>\n</invoke>',
        },
      ],
      [{ type: 'text', text: 'made the real call' }],
    ],
    assertions: [
      { kind: 'run-exit', label: 'opencode run exits 0' },
      { kind: 'min-main-requests', count: 2, label: 'the correction drove a second turn' },
      {
        kind: 'message-contains',
        needle: '[supervisor] Your last message wrote a `shell` tool call as text',
        label: 'the text tool call was detected and corrected',
      },
    ],
  },
];

// ── Step 7: main ───────────────────────────────────────────────────────

const main = async () => {
  const version = spawnSync(opencodeBin, ['--version'], { encoding: 'utf8', timeout: 30_000 });
  console.log(`v2 smoke: opencode binary ${String(version.stdout ?? '').trim() || '(no version output)'}`);
  if (version.status !== 0) {
    fail(`cannot run ${opencodeBin} --version (status ${version.status})`);
  }

  const pkgDir = packAndInstall();
  console.log(`v2 smoke: installed package at ${pkgDir}`);

  const outcomes = [runLoadCheck(pkgDir)];
  const selected = SCENARIOS.filter((scenario) => only === undefined || scenario.name === only);
  let port = 12100;
  for (const scenario of selected) {
    process.stdout.write(`v2 smoke: running scenario ${scenario.name} (${scenario.behavior})...\n`);
    const outcome = await runScenario(scenario, pkgDir, port);
    // The load check and scenario ports never collide; advance per scenario.
    port += 1;
    outcomes.push(outcome);
  }

  let failed = 0;
  const lines = [];
  for (const outcome of outcomes) {
    lines.push(`\n${outcome.scenario.name} — ${outcome.scenario.behavior ?? 'the built package registers'}`);
    for (const result of outcome.results) {
      const mark = result.pass ? 'PASS' : 'FAIL';
      if (!result.pass) failed += 1;
      lines.push(`  [${mark}] ${result.label} (${result.detail})`);
    }
    if (outcome.results.length === 0) {
      lines.push('  (no assertions ran)');
      failed += 1;
    }
  }
  console.log(lines.join('\n'));

  if (failed > 0) {
    console.log(`\nv2 smoke: ${failed} assertion(s) failed; work dir kept at ${work}`);
    for (const outcome of outcomes) {
      const d = outcome.diagnostics ?? {};
      const parts = [];
      if (d.stderrTail) parts.push(`--- ${outcome.scenario.name} stderr tail ---\n${d.stderrTail}`);
      if (d.stdoutTail) parts.push(`--- ${outcome.scenario.name} stdout tail ---\n${d.stdoutTail}`);
      if (parts.length > 0) console.log(parts.join('\n'));
    }
    process.exit(1);
  }
  console.log('\nv2 smoke: all scenarios passed');
  if (!keep) {
    fs.rmSync(work, { recursive: true, force: true });
  } else {
    console.log(`v2 smoke: work dir kept at ${work}`);
  }
};

main().catch((error) => {
  fail(`v2 smoke harness crashed: ${error?.stack ?? error}`);
});
