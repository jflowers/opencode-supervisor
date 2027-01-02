// Contract tests for the required `check` job (FR-127, FR-138): the
// test legs stay required beside both binary legs, the v1 terminal leg
// gates the merge too, and `check` passes only when every leg passes.
//
// The repo's ruleset requires a single status check named `check`, and
// ship's release preflight requires that same `check` conclusion on
// HEAD, so a leg that drops out of `check` silently stops gating both
// PRs and releases. These tests pin that contract against
// `.github/workflows/ci.yml` itself. The `check` job's aggregation
// script is extracted from the workflow and executed verbatim with
// workflow-shaped inputs rather than restated here: a restated copy
// would keep passing while the real workflow drifted. `gaze` stays
// report-only (FR-118) — its required role is running on every pull
// request and push, never gating the merge.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const workflowPath = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  '.github',
  'workflows',
  'ci.yml',
);

/** The raw lines of the CI workflow, read fresh per call. */
function workflowLines(): string[] {
  return fs.readFileSync(workflowPath, 'utf8').split('\n');
}

/**
 * The body lines of one job: everything between its `  <jobKey>:`
 * header and the next job-level key. Comment lines between jobs are
 * skipped, not treated as boundaries. Throws when the job is missing,
 * so a deleted leg fails these tests instead of silently leaving the
 * check job's net.
 * @param jobKey The workflow job's key (e.g. 'check').
 * @returns The job's body lines, without the header.
 */
function jobBody(jobKey: string): string[] {
  const lines = workflowLines();
  const start = lines.indexOf(`  ${jobKey}:`);
  assert.ok(start !== -1, `ci.yml has no job named '${jobKey}'`);
  const end = lines.findIndex(
    (line, index) => index > start && /^ {2}(?!#)\S/.test(line),
  );
  return lines.slice(start + 1, end === -1 ? lines.length : end);
}

/**
 * The job's `needs` entries, parsed from either the list form
 * (`needs: [a, b]`) or the scalar form (`needs: a`).
 * @param body The job body lines from jobBody.
 * @returns The needed job keys.
 */
function needsOf(body: string[]): string[] {
  const line = body.find((candidate) => /^ {4}needs: /.test(candidate));
  assert.ok(line, 'job has no needs entry');
  const value = line.trim().slice('needs: '.length).trim();
  if (!value.startsWith('[')) return [value];
  const inner = value.slice(1, value.lastIndexOf(']'));
  return inner
    .split(',')
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);
}

/**
 * The job's `run: |` literal block, dedented to its content
 * indentation. Extraction is the point: the scenario tests below run
 * the workflow's actual script, so an edit to the aggregation logic is
 * re-verified verbatim rather than against a stale copy.
 * @param body The job body lines from jobBody.
 * @returns The dedented script text.
 */
function runScriptOf(body: string[]): string {
  const runIndex = body.findIndex((line) => /^ {8}run: \|$/.test(line));
  assert.ok(runIndex !== -1, "job has no literal 'run: |' script block");
  const script: string[] = [];
  for (let index = runIndex + 1; index < body.length; index++) {
    const line = body[index];
    // Blank lines belong to the block scalar; the first non-blank line
    // back at the step's own indentation ends it.
    if (line.trim() === '') {
      script.push('');
      continue;
    }
    if (!line.startsWith('          ')) break;
    script.push(line.slice(10));
  }
  return script.join('\n');
}

/** One execution of the check job's script under a scenario. */
interface CheckRun {
  status: number;
  stdout: string;
  stderr: string;
}

/**
 * Runs the check job's aggregation script the way the workflow does:
 * bash with the `env:` block's variables set from the scenario. The
 * script sets `set -euo pipefail` itself, so a missing or renamed
 * variable fails the run instead of silently passing.
 * @param script The extracted `run:` block text.
 * @param scenario Values for TEST, NODE, V2, V1, GATE and EVENT.
 * @returns The exit status and captured output.
 */
function runCheck(script: string, scenario: Record<string, string>): CheckRun {
  const result = spawnSync('bash', ['-c', script], {
    encoding: 'utf8',
    env: { PATH: process.env.PATH ?? '', ...scenario },
  });
  return {
    status: result.status ?? -1,
    stdout: result.stdout ?? '',
    stderr: result.stderr ?? '',
  };
}

/** Every leg green, as a passing pull request reports them. */
const greenLegs: Record<string, string> = {
  TEST: 'success',
  NODE: 'success',
  V2: 'success',
  V1: 'success',
  GATE: 'success',
  EVENT: 'pull_request',
};

test('ci keeps every leg job defined', () => {
  // Adding a leg must not displace any existing job. jobBody asserts
  // on absence, naming the missing job. FR-138: test-v1 joins the
  // defined set; the aggregation test below pins its wiring into the
  // check job's needs.
  for (const jobKey of ['test', 'test-node', 'gaze-gate', 'gaze', 'test-v2', 'test-v1']) {
    jobBody(jobKey);
  }
});

test('ci check job aggregates the test legs, both binary legs, and the gaze gate', () => {
  const body = jobBody('check');
  const needs = needsOf(body);
  // Ship's release preflight requires the `check` conclusion on HEAD,
  // so a leg missing here stops gating releases too, not just PRs.
  for (const required of ['gaze-gate', 'test', 'test-node', 'test-v2', 'test-v1']) {
    assert.ok(needs.includes(required), `check needs must list '${required}'`);
  }
  // GitHub counts a skipped required check as passing, so check must
  // run even when a needed leg failed: `if: always()` turns a leg
  // failure into this job's failure instead of its skip.
  assert.ok(
    body.some((line) => /^ {4}if: always\(\)\s*$/.test(line)),
    "check must run with 'if: always()'",
  );
  // The scenario tests drive the script through these env names; pin
  // the mapping so the simulation stays the workflow's real wiring.
  const wiring: Array<[string, string]> = [
    ['TEST', '${{ needs.test.result }}'],
    ['NODE', '${{ needs.test-node.result }}'],
    ['V2', '${{ needs.test-v2.result }}'],
    ['V1', '${{ needs.test-v1.result }}'],
    ['GATE', '${{ needs.gaze-gate.result }}'],
    ['EVENT', '${{ github.event_name }}'],
  ];
  for (const [name, expression] of wiring) {
    assert.ok(
      body.some((line) => line.trim() === `${name}: ${expression}`),
      `check env must map ${name} from ${expression}`,
    );
  }
});

test('ci keeps the gaze report job report-only and always running', () => {
  // FR-118: gaze report MUST run on every pull request and push to
  // main, after the test job, and MUST NOT gate the merge. Its
  // 'required' role is being present on every run; an `if:` line could
  // quietly scope it away, so pin its absence.
  const body = jobBody('gaze');
  assert.ok(
    body.some((line) => /^ {4}name: gaze report\s*$/.test(line)),
    "gaze job keeps its 'gaze report' name",
  );
  assert.deepEqual(needsOf(body), ['test'], 'gaze report runs after the test job');
  assert.ok(
    !body.some((line) => /^ {4}if:/.test(line)),
    'gaze report must not carry an if: condition',
  );
});

test('ci check passes on a pull request when every leg including both binary legs succeeds', () => {
  const result = runCheck(runScriptOf(jobBody('check')), greenLegs);
  assert.equal(
    result.status,
    0,
    `stdout: ${result.stdout}\nstderr: ${result.stderr}`,
  );
  assert.match(result.stdout, /test: success, test-node: success, test-v2: success, test-v1: success, gaze-gate: success/);
});

test('ci check fails on a pull request when the v2 leg fails', () => {
  const result = runCheck(runScriptOf(jobBody('check')), { ...greenLegs, V2: 'failure' });
  assert.notEqual(result.status, 0);
  assert.match(result.stdout, /::error::test-v2: failure, want success/);
});

test('ci check fails closed when the v2 leg is skipped or cancelled', () => {
  const script = runScriptOf(jobBody('check'));
  for (const outcome of ['skipped', 'cancelled']) {
    const result = runCheck(script, { ...greenLegs, V2: outcome });
    assert.notEqual(result.status, 0, `V2=${outcome} must fail check`);
    assert.match(result.stdout, new RegExp(`::error::test-v2: ${outcome}, want success`));
  }
});

test('ci check fails on a pull request when the v1 terminal leg fails', () => {
  // FR-138's check-wiring scenario: a pull request where the v1
  // terminal leg fails must not pass the required check, so it cannot
  // merge while the v1 gate is red.
  const result = runCheck(runScriptOf(jobBody('check')), { ...greenLegs, V1: 'failure' });
  assert.notEqual(result.status, 0);
  assert.match(result.stdout, /::error::test-v1: failure, want success/);
});

test('ci check fails closed when the v1 leg is skipped or cancelled', () => {
  const script = runScriptOf(jobBody('check'));
  for (const outcome of ['skipped', 'cancelled']) {
    const result = runCheck(script, { ...greenLegs, V1: outcome });
    assert.notEqual(result.status, 0, `V1=${outcome} must fail check`);
    assert.match(result.stdout, new RegExp(`::error::test-v1: ${outcome}, want success`));
  }
});

test('ci check still requires the test leg', () => {
  const result = runCheck(runScriptOf(jobBody('check')), { ...greenLegs, TEST: 'failure' });
  assert.notEqual(result.status, 0);
  assert.match(result.stdout, /::error::test: failure, want success/);
});

test('ci check still requires the Node 22.18 floor leg', () => {
  const result = runCheck(runScriptOf(jobBody('check')), { ...greenLegs, NODE: 'failure' });
  assert.notEqual(result.status, 0);
  assert.match(result.stdout, /::error::test-node: failure, want success/);
});

test('ci check still requires the gaze gate on a pull request', () => {
  const result = runCheck(runScriptOf(jobBody('check')), { ...greenLegs, GATE: 'failure' });
  assert.notEqual(result.status, 0);
  assert.match(result.stdout, /::error::gaze-gate: failure, want success/);
});

test('ci check rejects a skipped gaze gate on a pull request', () => {
  // A skipped gate on a pull request must fail check: GitHub counts a
  // skipped required check as passing, so the aggregation has to turn
  // the skip into a failure rather than let it slip through.
  const result = runCheck(runScriptOf(jobBody('check')), { ...greenLegs, GATE: 'skipped' });
  assert.notEqual(result.status, 0);
  assert.match(result.stdout, /::error::gaze-gate: skipped, want success/);
});

test('ci check passes on a push when the gate is skipped and the legs succeed', () => {
  const result = runCheck(runScriptOf(jobBody('check')), {
    ...greenLegs,
    GATE: 'skipped',
    EVENT: 'push',
  });
  assert.equal(
    result.status,
    0,
    `stdout: ${result.stdout}\nstderr: ${result.stderr}`,
  );
  assert.match(result.stdout, /gaze-gate: skipped/);
});

test('ci check fails on a push when the v2 leg fails', () => {
  const result = runCheck(runScriptOf(jobBody('check')), {
    ...greenLegs,
    GATE: 'skipped',
    EVENT: 'push',
    V2: 'failure',
  });
  assert.notEqual(result.status, 0);
  assert.match(result.stdout, /::error::test-v2: failure, want success/);
});

test('ci check fails on a push when the v1 leg fails', () => {
  const result = runCheck(runScriptOf(jobBody('check')), {
    ...greenLegs,
    GATE: 'skipped',
    EVENT: 'push',
    V1: 'failure',
  });
  assert.notEqual(result.status, 0);
  assert.match(result.stdout, /::error::test-v1: failure, want success/);
});
