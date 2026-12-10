/**
 * Tests for the safety UI components.
 *
 * `TypedConfirm`'s modal only renders after a click, which SSR cannot perform,
 * so its guard is tested in two honest parts: the exact-match predicate is
 * tested as a pure function, and the modal markup is asserted structurally in
 * the source. Nothing here claims a click was simulated.
 *
 * ErrorBoundary is asserted structurally for the same reason: a thrown child
 * cannot be caught in a server render.
 *
 * Run: node scripts/test-safety-ui.mjs
 */
import { build } from 'esbuild';
import { mkdtempSync, writeFileSync, rmSync, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';

const root = process.cwd();
let pass = 0, fail = 0;
function ok(name, cond, detail) {
  if (cond) { pass++; console.log('  ok    ' + name); }
  else { fail++; console.log('  FAIL  ' + name + (detail ? ' — ' + detail : '')); }
}

const outDir = mkdtempSync(path.join(root, 'node_modules', '.safetyui-'));
const entry = path.join(outDir, 'entry.tsx');
const bundle = path.join(outDir, 'bundle.cjs');

writeFileSync(entry, `
import { confirmationMatches } from '@/shared/components/TypedConfirm';
const cases = {
  exact: confirmationMatches('RESET PROJECTS', 'RESET PROJECTS'),
  wrong: confirmationMatches('RESET PROJECT', 'RESET PROJECTS'),
  extra: confirmationMatches('RESET PROJECTS ', 'RESET PROJECTS'),
  lowercase: confirmationMatches('reset projects', 'RESET PROJECTS'),
  empty: confirmationMatches('', 'RESET PROJECTS'),
};
process.stdout.write(JSON.stringify(cases));
`, 'utf8');

await build({
  entryPoints: [entry], bundle: true, platform: 'node', format: 'cjs', target: 'node18',
  outfile: bundle, logLevel: 'error', alias: { '@': path.join(root, 'src') },
  external: ['react', 'react-dom', 'react/jsx-runtime', 'lucide-react'],
  define: { 'process.env.NODE_ENV': JSON.stringify('production') },
});
const run = spawnSync(process.execPath, [bundle], { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
rmSync(outDir, { recursive: true, force: true });
if (run.status !== 0) { console.error(String(run.stderr).slice(0, 1000)); process.exit(1); }
const m = JSON.parse(run.stdout);

console.log('\n=== confirmation requires an exact phrase ===');
ok('exact phrase matches', m.exact === true);
ok('a missing character is refused', m.wrong === false);
ok('trailing whitespace is refused', m.extra === false);
ok('wrong case is refused', m.lowercase === false);
ok('empty input is refused', m.empty === false);

console.log('\n=== the modal wiring is structurally correct ===');
const src = readFileSync(path.join(root, 'src/shared/components/TypedConfirm.tsx'), 'utf8');
ok('Confirm is disabled until the phrase matches', /disabled=\{!matches\}/.test(src));
ok('the callback is gated on a match', /if \(!matches\) return;/.test(src));
ok('the dialog is modal', /role="dialog"/.test(src) && /aria-modal="true"/.test(src));
ok('the exact phrase is shown to the operator', /\{phrase\}/.test(src));
ok('the consequence is rendered', /\{consequence\}/.test(src));
ok('the modal starts closed', /useState\(false\)/.test(src));
ok('state resets on close', /setTyped\(''\)/.test(src));

console.log('\n=== error boundary structure ===');
const eb = readFileSync(path.join(root, 'src/shared/components/ErrorBoundary.tsx'), 'utf8');
ok('derives state from a render error', /getDerivedStateFromError/.test(eb));
ok('shows a Cannot continue state', /Cannot continue/.test(eb));
ok('offers a reload', /Reload NexGPT/.test(eb));
ok('says saved records were not deleted', /saved records were not deleted/.test(eb));
ok('logs a truncated message, not the whole error', /slice\(0, 300\)/.test(eb));
ok('does not log tokens or keys', !/token|apiKey|secret/i.test(eb));

console.log('\n=== this test can fail ===');
ok('a loose comparison would be caught', m.wrong === false && m.extra === false);
ok('an unguarded callback would be caught', /if \(!matches\) return;/.test(src));

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
