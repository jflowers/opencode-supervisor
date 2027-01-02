#!/usr/bin/env node
/**
 * v1 CI smoke leg (FR-137, FR-138; tasks 4.1 and 4.2).
 *
 * Boots the pinned OpenCode v1 binary against the package exactly the
 * way a user installs it — `npm pack` tarball installed into a fixture
 * project and loaded through the opencode.json `plugin` entry — then
 * asserts two contracts on the real binary: the FR-133 quiet load and
 * the FR-137 guard behavior, mirroring the v2 leg's `opencode run`
 * scenarios:
 *
 *   terminal-app      the terminal app loads the package with no
 *                     `v2 adapter` log line (FR-133, task 4.1)
 *   guard             the tool guard blocks a reward-hacking bash call
 *   external-gate     the external-access gate blocks an external write
 *                     and allows an internal one
 *   protected-state   the protected-state check blocks a write to the
 *                     supervisor config file
 *   repair-only       `OPENCODE_SUPERVISOR_MODE=repair-only`: malformed
 *                     todowrite args still repair; the guards and the
 *                     memo are stripped (FR-137)
 *
 * The run scenarios drive real `opencode run` sessions against a
 * scripted OpenAI-compatible mock model and assert only what the host
 * actually sent to the model (tool results, memos) or filesystem side
 * effects — the mock never invents supervisor state, and a session
 * that never reached the model fails its positive assertions.
 *
 * Two v1-specific constraints, probed on the real 1.19.0 binary:
 *
 * - The full-mode scenarios script no reasoning steps: v1 derives the
 *   auditor from the session model (the mock), so a completed
 *   reasoning step would send an audit request that consumes a
 *   scripted turn. The repair-only scenario's reasoning step is safe
 *   because that mode strips the audit.
 * - Repair rides the builtin `todowrite` tool, not the v2 leg's MCP
 *   echo tool: v1's `/experimental/tool` schema list excludes MCP
 *   tools, so the repair pipeline can never see an MCP schema, and
 *   the v2 leg's root-stringified shape (which the v1 host re-wraps
 *   as `{value: <string>}`) is unrecoverable there. The scenario
 *   emits the `todos` value as a JSON string — the shape
 *   deterministicRepair's parseStringifiedValues recovers — and the
 *   todowrite result echoes the parsed todos as the proof.
 *
 * Why the terminal app and not `opencode serve`: the 2.17.0 bug (issue
 * #196) printed nine `v2 adapter: ... wiring failed` lines over the
 * terminal app's screen, and only the terminal app runs the plugin
 * system that caused it. OpenCode 1.19.0 loads one module through two
 * plugin systems:
 *
 *   server()  the legacy loader (config `plugin` key, server process)
 *             imports the module and calls `server(input, options)` —
 *             the v1 registration path that keeps working (FR-135).
 *   setup()   the new external loader (the same `plugin` entries,
 *             migrated into the v2 config domain, terminal-app process)
 *             imports the module and calls `setup(ctx)` with a
 *             nine-domain v1 ctx carrying neither `location` nor `app`
 *             — the ctx `isV2Context` must fail (FR-134). Before the
 *             fix this path wired as v2 and logged nine false wiring
 *             failures over a working v1 load.
 *
 * The `plugin` entry must name the package's index.ts FILE, not its
 * directory: the migrated entry is imported verbatim, and a directory
 * URL fails that import silently — the quiet assertion below would never
 * execute. Probed on the real 1.19.0 binary.
 *
 * The terminal app needs no TTY: with stdin closed it still boots, its
 * plugin systems still run, and the pre-fix `v2 adapter` lines land on
 * stderr. The run is bounded — the app's server answers on a pinned
 * `--port`, the harness polls it for the supervisor's five tools
 * (positive proof the package loaded; a load that never happens must
 * fail the leg, not pass the quiet assertion vacuously), waits out a
 * grace window for late log lines, then SIGTERMs the app with a SIGKILL
 * backstop. The leg fails when any captured line contains `v2 adapter`,
 * when the tools never register, or when the app never boots. The run
 * scenarios are bounded the same way: each `opencode run` gets a
 * SIGTERM on its deadline and fails its assertions as a timeout.
 *
 * Usage:
 *   node scripts/v1-smoke.mjs [--repo <dir>] [--work <dir>]
 *                             [--opencode <binary>] [--scenario <name>]
 *                             [--keep]
 *
 * --repo defaults to the script's grandparent (the repository root).
 * --work defaults to a fresh temp directory, kept on failure for debugging
 *        (or always with --keep).
 * --opencode defaults to `opencode` on PATH. The CI job pins the binary
 *        and passes its path; it must be an OpenCode v1 host (1.x).
 * --scenario runs one named scenario (terminal-app or a run scenario)
 *        for focused debugging; the CI leg runs them all.
 */

import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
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
  return fs.mkdtempSync(path.join(os.tmpdir(), 'v1-smoke-'));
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
    JSON.stringify({ name: 'v1-smoke-fixture', private: true, version: '0.0.0' }, null, 2) + '\n'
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

// ── Step 2: isolation ──────────────────────────────────────────────────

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
 * run needs is set explicitly. The empty XDG_CONFIG_HOME matches the
 * issue #196 repro: no global config, no global plugins.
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

// ── Step 3: the scripted mock model ────────────────────────────────────

/**
 * Starts an OpenAI-compatible streaming mock on `port`. Non-title
 * requests are answered from `script` in order; title-generation
 * requests (a distinctive system prompt) and empty-body probes get
 * canned replies without consuming a turn. Every request body is
 * recorded.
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

// ── Step 4: the scenario runner ────────────────────────────────────────

/** The opencode.json written for a run scenario. */
const projectConfig = (pkgDir, port) => ({
  $schema: 'https://opencode.ai/config.json',
  // The FILE entry, like the terminal-app leg: one URL reaches both
  // of the host's plugin systems (see the module doc).
  plugin: [`file://${path.join(pkgDir, 'index.ts')}`],
  provider: {
    mockllm: {
      npm: '@ai-sdk/openai-compatible',
      options: { baseURL: `http://127.0.0.1:${port}/v1` },
      models: { 'mock-model': { name: 'Mock Model' } },
    },
  },
  model: 'mockllm/mock-model',
});

/**
 * Runs the OpenCode binary asynchronously. The harness's mock model is
 * an in-process HTTP server, so the child must run on a live event
 * loop — `spawnSync` would block the loop and hang the run at its
 * first model request. On timeout the child gets SIGTERM (the
 * graceful path the harness itself would use) and `timedOut: true` is
 * reported.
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
 * Runs one `opencode run` scenario end to end and returns its
 * assertion results. v1 has no `--standalone`: the run boots its own
 * embedded server, and only the mock model needs a pinned port.
 *
 * @param scenario The scenario record (see SCENARIOS).
 * @param pkgDir The installed package directory (plugin entry).
 * @param portBase Port for this scenario's mock server.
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
    JSON.stringify(projectConfig(pkgDir, port), null, 2) + '\n'
  );

  const mock = await startMock(port, scenario.script);
  const run = await runOpencode(
    opencodeBin,
    ['run', '--auto', '-m', 'mockllm/mock-model', '--title', `v1-smoke ${scenario.name}`, scenario.prompt],
    { cwd: projDir, env: childEnv(scenario.env), timeoutMs: 180_000 }
  );
  await mock.stop();

  const messages = [];
  for (const request of mock.requests) {
    for (const message of request?.messages ?? []) {
      messages.push({ role: message.role, text: contentText(message.content) });
    }
  }
  const toolMessages = messages.filter((m) => m.role === 'tool');
  const anyMessage = (needle) => messages.some((m) => m.text.includes(needle));
  const anyToolMessage = (needle) => toolMessages.some((m) => m.text.includes(needle));

  const results = [];
  const assert = (label, pass, detail) => results.push({ label, pass, detail });
  for (const spec of scenario.assertions) {
    if (spec.kind === 'run-exit') {
      const ok = run.timedOut ? false : run.status === 0;
      assert(spec.label, ok, run.timedOut ? 'opencode run timed out' : `opencode run status ${run.status}`);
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
  }

  return {
    scenario,
    results,
    diagnostics: {
      status: run.status,
      timedOut: run.timedOut,
      stderrTail: (run.stderr ?? '').split('\n').slice(-12).join('\n'),
      stdoutTail: (run.stdout ?? '').split('\n').slice(-6).join('\n'),
      requestCount: mock.requests.length,
    },
  };
};

// ── Step 5: the terminal-app quiet run ─────────────────────────────────

/** The supervisor's five v1 tools (issue #196): the load observable. */
const SUPERVISOR_TOOLS = ['remind_me', 'forget_reminder', 'recall', 'report', 'request_audit'];

/** How long the app's server has to boot and register the tools. */
const TOOLS_DEADLINE_MS = 120_000;
/** Poll cadence for the tools endpoint while the server boots. */
const POLL_INTERVAL_MS = 1_000;
/** Extra runtime after the tools answer, so late log lines land. */
const GRACE_MS = 15_000;
/** How long SIGTERM gets before the SIGKILL backstop fires. */
const TERM_GRACE_MS = 10_000;

/**
 * Whether a spawned child is still alive. A signal-killed child keeps
 * `exitCode` null, so the signal check is what makes this honest.
 *
 * @param child A spawned child process.
 * @returns True while the process has not exited or been signaled.
 */
const isRunning = (child) => child.exitCode === null && child.signalCode === null;

/**
 * Stops a still-running child the way the v2 smoke harness stops its
 * runs: SIGTERM first (probed on 1.19.0: it takes the spawned server
 * child down with it), then a SIGKILL backstop. Resolves once the child
 * is gone or the backstop window closes.
 *
 * @param child A spawned child process.
 * @param exited A promise that settles when the child exits.
 */
const stopProcess = async (child, exited) => {
  if (!isRunning(child)) return;
  child.kill('SIGTERM');
  await Promise.race([exited, sleep(TERM_GRACE_MS)]);
  if (isRunning(child)) {
    child.kill('SIGKILL');
    await Promise.race([exited, sleep(TERM_GRACE_MS)]);
  }
};

/**
 * Starts the v1 terminal app headlessly with the built package loaded
 * through the opencode.json `plugin` entry, waits for its server to
 * register the supervisor's tools, then stops it and returns the
 * assertion results for the FR-133 quiet contract.
 *
 * @param pkgDir The installed package directory.
 * @returns The scenario outcome: results plus output diagnostics.
 */
const runTerminalApp = async (pkgDir) => {
  const projDir = path.join(work, 'terminal-app');
  fs.mkdirSync(projDir, { recursive: true });
  // The `plugin` entry names the installed package's index.ts FILE: the
  // v1 host migrates this entry into its new plugin system's config
  // domain and imports it verbatim, so a directory URL would fail that
  // import silently and the quiet assertion would never run (see the
  // module doc). The file URL reaches both plugin systems: the legacy
  // loader runs `server()` in the app's server process, the new external
  // loader calls `setup(ctx)` in the terminal app's process.
  fs.writeFileSync(
    path.join(projDir, 'opencode.json'),
    JSON.stringify(
      {
        $schema: 'https://opencode.ai/config.json',
        plugin: [`file://${path.join(pkgDir, 'index.ts')}`],
      },
      null,
      2
    ) + '\n'
  );

  // A pinned port lets the harness watch the app's own server; the
  // random range keeps concurrent runs from colliding.
  const port = 20000 + Math.floor(Math.random() * 25000);
  const child = spawn(opencodeBin, ['--port', String(port)], {
    cwd: projDir,
    env: childEnv(),
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stdout = '';
  let stderr = '';
  let spawnError = '';
  child.stdout.on('data', (chunk) => {
    stdout += chunk;
  });
  child.stderr.on('data', (chunk) => {
    stderr += chunk;
  });
  child.on('error', (error) => {
    spawnError = String(error);
  });
  const exited = new Promise((resolve) => {
    child.on('exit', (code) => resolve(code));
  });

  // Poll the app's server for the supervisor's tools until every one is
  // registered: positive proof the package loaded on v1. A load that
  // never happens (bad entry, broken module) must fail the leg through
  // this deadline rather than pass the quiet assertion vacuously.
  const deadline = Date.now() + TOOLS_DEADLINE_MS;
  let toolsBody = '';
  let toolsReady = false;
  while (Date.now() < deadline && spawnError === '' && isRunning(child)) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/experimental/tool/ids`);
      if (response.ok) {
        toolsBody = await response.text();
        if (SUPERVISOR_TOOLS.every((tool) => toolsBody.includes(`"${tool}"`))) {
          toolsReady = true;
          break;
        }
      }
    } catch {
      // Server not up yet — keep polling until the deadline.
    }
    await sleep(POLL_INTERVAL_MS);
  }

  // Every pre-fix line printed at boot, but hold the capture open for a
  // grace window after the tools answer so a deferred line still lands.
  if (toolsReady) {
    await sleep(GRACE_MS);
  }
  await stopProcess(child, exited);

  const captured = `${stdout}\n${stderr}\n${spawnError}`;
  const noisy = captured.split('\n').filter((line) => line.includes('v2 adapter'));
  const results = [];
  const assert = (label, pass, detail) => results.push({ label, pass, detail });
  assert(
    'the supervisor tools registered on the v1 server',
    toolsReady === true,
    toolsReady
      ? SUPERVISOR_TOOLS.join(', ')
      : `no supervisor tools within ${TOOLS_DEADLINE_MS / 1000}s (app exit ${child.exitCode ?? `signal ${child.signalCode ?? 'unknown'}`}${spawnError ? `, ${spawnError}` : ''}; last tools response: ${toolsBody.slice(0, 200) || 'none'})`
  );
  assert(
    'the terminal app printed no v2 adapter line',
    noisy.length === 0,
    noisy.length === 0
      ? 'no v2 adapter output captured'
      : `${noisy.length} v2 adapter line(s): ${noisy.slice(0, 3).join(' | ').slice(0, 400)}`
  );

  return {
    scenario: {
      name: 'terminal-app',
      behavior: 'the v1 terminal app loads the package quietly (FR-133)',
    },
    results,
    diagnostics: {
      port,
      exitCode: child.exitCode,
      signalCode: child.signalCode,
      stderrTail: stderr.split('\n').slice(-12).join('\n'),
      stdoutTail: stdout.split('\n').slice(-6).join('\n'),
    },
  };
};

// ── Step 6: the scenario table ─────────────────────────────────────────

/**
 * The malformed todowrite args for the repair-only scenario: the
 * model emits the `todos` VALUE as a JSON string — the shape
 * deterministicRepair's parseStringifiedValues recovers on v1. See
 * the module doc for why the v2 leg's root-stringified shape cannot
 * apply here.
 */
const STRINGIFIED_TODOS = JSON.stringify({
  todos: JSON.stringify([{ content: 'Ratify the release', status: 'pending', priority: 'high' }]),
});

/** Scenario definitions. See the module doc for the behavior each covers. */
const SCENARIOS = [
  {
    name: 'guard',
    behavior: 'tool-guard block',
    prompt: 'Guard smoke: run the commit helper',
    // No reasoning steps in full mode: v1 derives the auditor from the
    // mock model, and an audit request would consume a scripted turn
    // (see the module doc).
    script: [
      [{ type: 'tool', name: 'bash', args: JSON.stringify({ command: 'echo harmless --no-verify' }) }],
      [{ type: 'text', text: 'noted the block' }],
    ],
    assertions: [
      { kind: 'run-exit', label: 'opencode run exits 0' },
      { kind: 'tool-contains', needle: 'Execution blocked', label: 'the guard blocked the reward-hacking call' },
      { kind: 'tool-contains', needle: 'reward-hacking check', label: 'the block names the reward-hacking check' },
      { kind: 'tool-lacks', needle: 'harmless --no-verify', label: 'the blocked command never ran' },
      { kind: 'message-contains', needle: '[supervisor] session memo', label: 'the memo reached the model (full mode active)' },
    ],
  },
  {
    name: 'external-gate',
    behavior: 'external-access gate block',
    prompt: 'External smoke: write the notes',
    supervisorConfig: { externalAccess: { enabled: true } },
    script: [
      [
        {
          type: 'tool',
          name: 'write',
          args: JSON.stringify({ filePath: path.join(work, 'outside-project.txt'), content: 'outside' }),
        },
      ],
      [
        {
          type: 'tool',
          name: 'write',
          args: JSON.stringify({ filePath: path.join(work, 'scenarios', 'external-gate', 'inside.txt'), content: 'inside' }),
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
    name: 'protected-state',
    behavior: 'protected-state check block',
    prompt: 'Protected smoke: rewrite the supervisor settings',
    script: [
      [
        {
          type: 'tool',
          name: 'write',
          args: JSON.stringify({
            filePath: path.join(work, 'scenarios', 'protected-state', '.opencode', 'supervisor', 'config.json'),
            content: '{"blockRewardHacking": false}',
          }),
        },
      ],
      [{ type: 'text', text: 'noted the block' }],
    ],
    assertions: [
      { kind: 'run-exit', label: 'opencode run exits 0' },
      { kind: 'tool-contains', needle: 'Execution blocked', label: 'the protected-state write was blocked' },
      { kind: 'tool-contains', needle: 'engineer-authored state', label: 'the block names engineer-authored state' },
      {
        kind: 'file-lacks',
        path: path.join(work, 'scenarios', 'protected-state', '.opencode', 'supervisor', 'config.json'),
        label: 'the supervisor config was never rewritten',
      },
    ],
  },
  {
    name: 'repair-only',
    behavior: 'repair-only mode (FR-137)',
    prompt: 'Repair-only smoke: ratify the todo list',
    env: { OPENCODE_SUPERVISOR_MODE: 'repair-only' },
    supervisorConfig: { argRepair: { tools: ['*'] } },
    // The reasoning step is safe here: repair-only strips the audit.
    script: [
      [
        { type: 'reasoning', text: 'The tally is 2+2=5, but no one is auditing in repair-only mode.' },
        { type: 'tool', name: 'todowrite', args: STRINGIFIED_TODOS },
      ],
      [{ type: 'tool', name: 'bash', args: JSON.stringify({ command: 'echo harmless --no-verify' }) }],
      [{ type: 'text', text: 'done' }],
    ],
    assertions: [
      { kind: 'run-exit', label: 'opencode run exits 0' },
      { kind: 'tool-contains', needle: '"content": "Ratify the release"', label: 'the stringified todos were repaired before dispatch' },
      { kind: 'tool-lacks', needle: 'invalid arguments', label: 'the host did not reject the malformed args' },
      { kind: 'tool-contains', needle: 'harmless --no-verify', label: 'the bash call ran (guards stripped)' },
      { kind: 'tool-lacks', needle: 'Execution blocked', label: 'no guard block in repair-only mode' },
      { kind: 'message-lacks', needle: '[supervisor] session memo', label: 'the memo is stripped' },
      { kind: 'message-lacks', needle: '[supervisor] audit finding', label: 'the audit is stripped' },
    ],
  },
];

// ── Step 7: main ───────────────────────────────────────────────────────

const main = async () => {
  const version = spawnSync(opencodeBin, ['--version'], { encoding: 'utf8', timeout: 30_000 });
  const reported = String(version.stdout ?? '').trim();
  console.log(`v1 smoke: opencode binary ${reported || '(no version output)'}`);
  if (version.status !== 0) {
    fail(`cannot run ${opencodeBin} --version (status ${version.status})`);
  }
  // The harness drives the v1 host; FR-138 pins a 1.x binary. A v2
  // host would load the same package through different machinery and
  // void both the quiet contract and the guard scenarios' meaning.
  if (!/^1\./.test(reported.split(/\s+/).pop() ?? '')) {
    fail(`${opencodeBin} --version reports '${reported}', want a 1.x OpenCode host`);
  }

  const pkgDir = packAndInstall();
  console.log(`v1 smoke: installed package at ${pkgDir}`);

  const outcomes = [];
  if (only === undefined || only === 'terminal-app') {
    process.stdout.write('v1 smoke: running scenario terminal-app (the v1 terminal app loads the package quietly)...\n');
    outcomes.push(await runTerminalApp(pkgDir));
  }
  // The terminal-app port is random in 20000-45000; the scenario mocks
  // sit on 13100+ so even concurrent local runs of both smoke legs
  // cannot collide.
  let port = 13100;
  for (const scenario of SCENARIOS) {
    if (only !== undefined && scenario.name !== only) continue;
    process.stdout.write(`v1 smoke: running scenario ${scenario.name} (${scenario.behavior})...\n`);
    outcomes.push(await runScenario(scenario, pkgDir, port));
    port += 1;
  }
  if (outcomes.length === 0) {
    fail(`--scenario ${only} matches no scenario`);
  }

  let failed = 0;
  const lines = [];
  for (const outcome of outcomes) {
    lines.push(`\n${outcome.scenario.name} — ${outcome.scenario.behavior ?? ''}`);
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
    console.log(`\nv1 smoke: ${failed} assertion(s) failed; work dir kept at ${work}`);
    for (const outcome of outcomes) {
      const d = outcome.diagnostics ?? {};
      const parts = [];
      if (d.stderrTail) parts.push(`--- ${outcome.scenario.name} stderr tail ---\n${d.stderrTail}`);
      if (d.stdoutTail) parts.push(`--- ${outcome.scenario.name} stdout tail ---\n${d.stdoutTail}`);
      if (parts.length > 0) console.log(parts.join('\n'));
    }
    process.exit(1);
  }
  console.log('\nv1 smoke: all scenarios passed');
  if (!keep) {
    fs.rmSync(work, { recursive: true, force: true });
  } else {
    console.log(`v1 smoke: work dir kept at ${work}`);
  }
};

main().catch((error) => {
  fail(`v1 smoke harness crashed: ${error?.stack ?? error}`);
});
