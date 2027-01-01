// Checks the npm tarball before publishing: the plugin entry and every
// module it imports must ship, and repository tooling must not. The
// manifest and the shipped entry must also keep the dual-runtime
// contract (FR-124, FR-125): both export keys name the one entry file,
// index.ts carries the v2 `...Plugin.define` spread beside the v1
// `server`, the v2 SDK is an exact-pinned dependency, and the v1 SDK
// stays a peer. Run with `npm run verify:package` (prepublishOnly runs
// it too).
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';

function fail(message) {
  console.error(`package verification failed: ${message}`);
  process.exit(1);
}

const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
// One artifact serves both hosts (FR-124): a second entry file would
// fork the dual-runtime contract, so both export keys name index.ts.
if (pkg.exports?.['.'] !== './index.ts') fail("exports['.'] must be ./index.ts");
if (pkg.exports?.['./server'] !== './index.ts') fail("exports['./server'] must be ./index.ts");
if (
  typeof pkg.engines?.opencode !== 'string' ||
  !/\S/.test(pkg.engines.opencode) ||
  !/(?:>=|<=|>|<|\^|~|=|\d)/.test(pkg.engines.opencode)
) fail('engines.opencode must declare the supported opencode range');
// Both SDK entries (FR-125): the v2 SDK is an exact-pinned runtime
// dependency — a range or tag could resolve a `Plugin.define` shape the
// build was never tested against — and the v1 SDK stays a peer on the
// host. The pin must be a complete major.minor.patch (prerelease and
// build metadata allowed): partial spellings like '2', '2.7' or '2.x'
// are ranges in npm's eyes — the exact drift this gate blocks (review
// round 2).
const v2Sdk = pkg.dependencies?.['@opencode/plugin'];
if (typeof v2Sdk !== 'string' || v2Sdk.length === 0) fail('@opencode/plugin must be a dependency for the v2 export (FR-125)');
if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/.test(v2Sdk)) fail(`@opencode/plugin must be an exact version, not a range or tag: '${v2Sdk}' (FR-125)`);
if (!pkg.peerDependencies?.['@opencode-ai/plugin']) fail('@opencode-ai/plugin must stay in peerDependencies for the v1 host (FR-125)');
if (pkg.dependencies?.['@opencode-ai/plugin']) fail('@opencode-ai/plugin belongs in peerDependencies, not dependencies');

const [report] = JSON.parse(execFileSync('npm', ['pack', '--dry-run', '--json', '--ignore-scripts'], { encoding: 'utf8' }));
const files = new Set(report.files.map((f) => f.path));

const required = ['package.json', 'index.ts', 'README.md', 'CHANGELOG.md', 'LICENSE'];
for (const name of readdirSync('src')) if (name.endsWith('.ts')) required.push(`src/${name}`);
for (const file of required) if (!files.has(file)) fail(`missing from the tarball: ${file}`);

// The dual-runtime export (FR-124): the shipped entry must carry both
// loaders on one export — the v2 `...Plugin.define({ id, setup })`
// spread beside the v1 `server` — or one host loads the artifact and
// finds nothing to call. The export is one line today; a rewrite that
// splits it updates this gate with it.
const dualExport = /export\s+(?:const|default)[^\n]*\.\.\.\s*Plugin\.define\s*\([^\n]*\bserver\b/;
if (!dualExport.test(readFileSync('index.ts', 'utf8'))) {
  fail('index.ts must export { ...Plugin.define({ id, setup }), server } — the dual-runtime shape (FR-124)');
}

const forbidden = [/^\.opencode\//, /^\.uf\//, /^\.specify\//, /^openspec\//, /^test\//, /^scripts\//, /^\.github\//, /^node_modules\//, /^bun\.lock$/, /^opencode\.json$/];
for (const file of files) if (forbidden.some((re) => re.test(file))) fail(`should not ship: ${file}`);

// Every relative import in shipped .ts files must resolve to a shipped file.
for (const file of files) {
  if (!file.endsWith('.ts')) continue;
  const text = readFileSync(file, 'utf8');
  for (const m of text.matchAll(/from\s+'(\.{1,2}\/[^']+)'/g)) {
    const target = new URL(m[1], `file:///${file}`).pathname.slice(1);
    if (!files.has(target)) fail(`${file} imports ${m[1]}, which is not in the tarball`);
  }
}

console.log(`package ok: ${report.name}@${report.version}, ${files.size} files, ${report.size} bytes packed`);
