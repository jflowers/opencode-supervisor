// FR-124/FR-125 build-time guard: scripts/verify-package.mjs pins the
// dual-runtime package contract before publish — both export keys name
// the one entry file, the shipped entry carries the
// `...Plugin.define({ id, setup })` spread beside `server`, the v2 SDK
// (`@opencode/plugin`) is an exact-pinned dependency, and the v1 SDK
// (`@opencode-ai/plugin`) stays a peer. These tests run the script
// against throwaway fixture packages: a well-formed fixture passes, and
// each contract break fails naming the break. The manifest checks run
// before `npm pack`, so those failures are fast; the passing case and
// the shipped-entry cases exercise the full pack.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const script = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'scripts', 'verify-package.mjs');

/** The script's exit code and captured output for one fixture package. */
interface VerifyResult {
  status: number;
  stdout: string;
  stderr: string;
}

function runVerify(cwd: string): VerifyResult {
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

/** A minimal well-formed manifest; each test mutates its own copy. */
interface FixtureManifest {
  name: string;
  version: string;
  type: string;
  exports: Record<string, string>;
  files: string[];
  engines: { opencode: string };
  dependencies: Record<string, string>;
  peerDependencies: Record<string, string>;
}

function goodManifest(): FixtureManifest {
  return {
    name: 'fixture-supervisor',
    version: '0.0.0',
    type: 'module',
    exports: { '.': './index.ts', './server': './index.ts' },
    files: ['index.ts', 'src/', 'README.md', 'CHANGELOG.md', 'LICENSE'],
    engines: { opencode: '>=1.18.29 <2.0.0 || >=2.7.0 <3.0.0' },
    dependencies: { '@opencode/plugin': '2.7.0' },
    peerDependencies: { '@opencode-ai/plugin': '>=1.18.29' },
  };
}

/** A shipped entry carrying the dual-runtime export (FR-124). */
const goodEntry = [
  "import { Plugin } from '@opencode/plugin';",
  'const setup = () => {};',
  'const server = () => ({});',
  "export const plugin = { ...Plugin.define({ id: 'fixture', setup }), server };",
  'export default plugin;',
  '',
].join('\n');

/**
 * A throwaway package tree shaped like the release: manifest, a
 * dual-runtime entry, one src/ module, and the always-shipped docs.
 * @param manifest The fixture's package.json content.
 * @param entryText The fixture's index.ts content.
 * @returns The temp directory root holding the fixture.
 */
function fixturePackage(manifest: FixtureManifest, entryText: string): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'supervisor-verify-'));
  fs.writeFileSync(path.join(root, 'package.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  fs.mkdirSync(path.join(root, 'src'));
  fs.writeFileSync(path.join(root, 'index.ts'), entryText);
  fs.writeFileSync(path.join(root, 'src', 'one.ts'), 'export const one = 1;\n');
  for (const name of ['README.md', 'CHANGELOG.md', 'LICENSE']) fs.writeFileSync(path.join(root, name), 'fixture\n');
  return root;
}

/** Runs one fixture and asserts the expected clean pass. */
function assertPasses(root: string): void {
  const result = runVerify(root);
  assert.equal(result.status, 0, `stderr: ${result.stderr}`);
  assert.match(result.stdout, /package ok: fixture-supervisor@0\.0\.0/);
}

/** Runs one fixture and asserts a failure naming the expected marker. */
function assertFails(root: string, expected: RegExp): void {
  const result = runVerify(root);
  assert.equal(result.status, 1, `stdout: ${result.stdout}\nstderr: ${result.stderr}`);
  assert.match(result.stderr, expected);
}

test('verify-package passes a package with the dual-runtime contract intact', () => {
  const root = fixturePackage(goodManifest(), goodEntry);
  try {
    assertPasses(root);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('verify-package fails when exports["."] names a second entry file', () => {
  const manifest = goodManifest();
  manifest.exports['.'] = './v2.ts';
  const root = fixturePackage(manifest, goodEntry);
  try {
    assertFails(root, /exports\['\.'\] must be \.\/index\.ts/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('verify-package fails when the v2 SDK dependency is missing', () => {
  const manifest = goodManifest();
  delete manifest.dependencies['@opencode/plugin'];
  const root = fixturePackage(manifest, goodEntry);
  try {
    assertFails(root, /@opencode\/plugin must be a dependency .*FR-125/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('verify-package fails when the v2 SDK pin floats as a range', () => {
  const manifest = goodManifest();
  manifest.dependencies['@opencode/plugin'] = '^2.7.0';
  const root = fixturePackage(manifest, goodEntry);
  try {
    assertFails(root, /@opencode\/plugin must be an exact version, not a range or tag: '\^2\.7\.0' \(FR-125\)/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('verify-package fails when the v2 SDK pin is a dist-tag', () => {
  const manifest = goodManifest();
  manifest.dependencies['@opencode/plugin'] = 'latest';
  const root = fixturePackage(manifest, goodEntry);
  try {
    assertFails(root, /@opencode\/plugin must be an exact version, not a range or tag: 'latest' \(FR-125\)/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('verify-package fails when the v2 SDK pin is a partial version (review round 2)', () => {
  // '2', '2.7', and '2.7.x' each start with a digit and carry no range
  // metacharacters, but npm treats each as a range — the exact drift
  // the FR-125 pin exists to block.
  const partialPins: Array<[string, RegExp]> = [
    ['2', /must be an exact version, not a range or tag: '2' \(FR-125\)/],
    ['2.7', /must be an exact version, not a range or tag: '2\.7' \(FR-125\)/],
    ['2.7.x', /must be an exact version, not a range or tag: '2\.7\.x' \(FR-125\)/],
  ];
  for (const [pin, expected] of partialPins) {
    const manifest = goodManifest();
    manifest.dependencies['@opencode/plugin'] = pin;
    const root = fixturePackage(manifest, goodEntry);
    try {
      assertFails(root, expected);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  }
});

test('verify-package fails when engines.opencode is not a real range (review round 2)', () => {
  // An empty, whitespace-only, or non-comparator value must not
  // satisfy the dual-runtime manifest check.
  for (const engines of ['', '   ', 'none']) {
    const manifest = goodManifest();
    manifest.engines.opencode = engines;
    const root = fixturePackage(manifest, goodEntry);
    try {
      assertFails(root, /engines\.opencode must declare the supported opencode range/);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  }
});

test('verify-package fails when the v1 SDK peer entry is missing', () => {
  const manifest = goodManifest();
  delete manifest.peerDependencies['@opencode-ai/plugin'];
  const root = fixturePackage(manifest, goodEntry);
  try {
    assertFails(root, /@opencode-ai\/plugin must stay in peerDependencies .*FR-125/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('verify-package fails when the v1 SDK sits in dependencies', () => {
  const manifest = goodManifest();
  manifest.dependencies['@opencode-ai/plugin'] = '>=1.18.29';
  const root = fixturePackage(manifest, goodEntry);
  try {
    assertFails(root, /@opencode-ai\/plugin belongs in peerDependencies, not dependencies/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('verify-package fails when the shipped entry drops the Plugin.define spread', () => {
  // Only the spread leaves; `server` and the v2 SDK import remain, so
  // this pins the v2 loader half of FR-124 specifically.
  const entry = goodEntry.replace("...Plugin.define({ id: 'fixture', setup }), ", '');
  const root = fixturePackage(goodManifest(), entry);
  try {
    assertFails(root, /dual-runtime shape \(FR-124\)/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('verify-package fails when the export carries the spread without server', () => {
  // Only `server` leaves the export; the spread and the v2 SDK import
  // remain, so this pins the v1 loader half of FR-124 specifically.
  const entry = goodEntry.replace('), server }', ') }');
  const root = fixturePackage(goodManifest(), entry);
  try {
    assertFails(root, /dual-runtime shape \(FR-124\)/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
