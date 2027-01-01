// FR-131 build-time guard: scripts/check-bun-usage.mjs scans the shipped
// sources (index.ts and src/) for Bun-only APIs — `Bun.` globals and
// `bun:` imports — so one package runs on both OpenCode v1 and v2. These
// tests run the script against throwaway fixture trees: a clean tree
// passes, Bun-only usage fails naming the file and line, and a tree
// missing its sources fails closed. The script reads its paths relative
// to the working directory, so each fixture runs in its own temp dir.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const script = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'scripts', 'check-bun-usage.mjs');

/** The script's exit code and captured output for one fixture tree. */
interface CheckResult {
  status: number;
  stdout: string;
  stderr: string;
}

function runCheck(cwd: string): CheckResult {
  try {
    // stdio is explicit because Bun's execFileSync forwards the child's
    // stderr to the console where Node captures it; 'pipe' keeps both
    // runners quiet and the output on the thrown error.
    const stdout = execFileSync(process.execPath, [script], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    return { status: 0, stdout, stderr: '' };
  } catch (error) {
    const err = error as { status?: number; stdout?: string; stderr?: string };
    return { status: err.status ?? 1, stdout: err.stdout ?? '', stderr: err.stderr ?? '' };
  }
}

/** A throwaway source tree shaped like the package (index.ts plus src/). */
function fixtureTree(files: Record<string, string>): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'supervisor-bun-check-'));
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
    fs.writeFileSync(path.join(root, name), text);
  }
  return root;
}

test('check-bun-usage passes a source tree with no Bun-only APIs', () => {
  const root = fixtureTree({
    'index.ts': "import { readFileSync } from 'node:fs';\nexport const read = readFileSync;\n",
    'src/config-file.ts': "import path from 'node:path';\nexport const joined = path.join('a', 'b');\n",
    'src/deep/nested.ts': 'export const answer = 6 * 7;\n',
  });
  try {
    const result = runCheck(root);
    assert.equal(result.status, 0);
    // Three files: index.ts plus both src/ entries, proving the walk
    // descends into src/'s subdirectories instead of scanning flat.
    assert.match(result.stdout, /no Bun-only API usage in 3 scanned source files/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('check-bun-usage fails on Bun globals and bun imports, naming file and line', () => {
  const root = fixtureTree({
    'index.ts': 'const env = Bun.env.SUPERVISOR;\nconst file = Bun?.file("memo.txt");\n',
    'src/sql.ts': "import { sql } from 'bun:sqlite';\nexport const db = sql('select 1');\n",
    'src/bare.ts': "import { file } from 'bun';\nexport const reader = file;\n",
  });
  try {
    const result = runCheck(root);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /index\.ts:1: Bun global access/);
    assert.match(result.stderr, /index\.ts:2: Bun global access/);
    assert.match(result.stderr, /src\/sql\.ts:1: Bun module import/);
    assert.match(result.stderr, /src\/bare\.ts:1: Bun module import/);
    assert.match(result.stderr, /FR-131/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('check-bun-usage fails closed when the shipped sources are missing', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'supervisor-bun-check-'));
  try {
    const result = runCheck(root);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /cannot read src/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
