// Build-time guard for FR-131: one published package must run on both
// OpenCode v1 and v2, so the shipped sources (index.ts and src/) must not
// use Bun-only APIs. The typecheck cannot catch this — tsconfig.json
// loads bun-types, so a `Bun.` global typechecks fine and only fails at
// runtime on a host without Bun — so this scan is the recorded design
// decision (D6, openspec/changes/support-opencode-v1-and-v2-from-one-pack):
// a literal, grep-style pass that fails on any `Bun.` global access
// (including `Bun?.`) or `bun:` module import. The scan is raw and
// line-based — prose mentioning `Bun.` fails too, so reword the comment
// rather than suppress the check. Run with `npm run check:bun-usage`;
// CI runs it in the test job (.github/workflows/ci.yml) and the release
// checks run it too (.github/workflows/publish.yml).
import { readdirSync, readFileSync } from 'node:fs';

function fail(message) {
  console.error(`Bun-usage check failed: ${message}`);
  process.exit(1);
}

const CHECKS = [
  {
    // `Bun.` global access, including `Bun?.`: Bun.file(), Bun.env.FOO.
    pattern: /\bBun\s*\??\./g,
    label: 'Bun global access',
  },
  {
    // Bun modules: any `bun:`-prefixed specifier, and the bare `bun`
    // module in import/require position: from 'bun', import 'bun',
    // import('bun'), require('bun').
    pattern: /['"]bun:|\b(?:from|import|require)\s*\(?\s*['"]bun['"]/g,
    label: 'Bun module import',
  },
];

const sources = ['index.ts'];

// src/ is walked recursively: the tarball ships the whole directory, so a
// Bun-only API in any nested module would reach both hosts.
function collectSources(dir) {
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch (err) {
    fail(`cannot read ${dir}: ${err.message}`);
  }
  for (const entry of entries) {
    const file = `${dir}/${entry.name}`;
    if (entry.isDirectory()) collectSources(file);
    else if (entry.isFile()) sources.push(file);
  }
}

collectSources('src');

const violations = [];
for (const file of sources) {
  let text;
  try {
    text = readFileSync(file, 'utf8');
  } catch (err) {
    fail(`cannot read ${file}: ${err.message}`);
  }
  const lines = text.split('\n');
  for (const [index, line] of lines.entries()) {
    for (const check of CHECKS) {
      for (const match of line.matchAll(check.pattern)) {
        violations.push(`${file}:${index + 1}: ${check.label}: ${line.trim()}`);
      }
    }
  }
}

if (violations.length > 0) {
  for (const violation of violations) console.error(violation);
  fail(
    `${violations.length} Bun-only API ${violations.length === 1 ? 'usage' : 'usages'} in the shipped sources; ` +
      'use Node-standard APIs (node:fs, node:path, node:os) that both OpenCode runtimes provide (FR-131)',
  );
}

console.log(`no Bun-only API usage in ${sources.length} scanned source files (index.ts, src/)`);
