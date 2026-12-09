/**
 * Tests for the mandatory terms & risk gate.
 *
 * Acceptance criterion: "no one can pass without agreeing to them". A gate that
 * fails open on a corrupt value, a stale version, or a half-accepted set would
 * look correct in the happy path and be useless. Every denial path is asserted
 * here, and each acceptance document is checked independently.
 *
 * Run: node scripts/test-terms.mjs
 */
import { build } from 'esbuild';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';

const root = process.cwd();
const outDir = mkdtempSync(path.join(root, 'node_modules', '.termstest-'));
const entry = path.join(outDir, 'entry.ts');
const bundle = path.join(outDir, 'bundle.cjs');

writeFileSync(entry, `
import {
  TERMS_VERSION, TERMS_DOCUMENTS, buildAcceptance, parseAcceptance,
  checkAcceptance, requiredIds, assertCanProceed,
} from '@/modules/compliance/terms';

const ids = requiredIds();
const now = () => '2026-12-09T00:00:00.000Z';
const full = buildAcceptance(ids, now);
const partial = buildAcceptance(ids.slice(0, -1), now);

const tampered = JSON.parse(JSON.stringify(full));
tampered.acceptances[0].acceptedAt = '1999-01-01T00:00:00.000Z';
const extra = JSON.parse(JSON.stringify(full));
extra.acceptances.push({ documentId: 'forged', version: TERMS_VERSION, acceptedAt: now() });
const stale = { ...JSON.parse(JSON.stringify(full)), termsVersion: 'old-version' };

const out = {
  version: TERMS_VERSION,
  docCount: TERMS_DOCUMENTS.length,
  requiredCount: ids.length,
  allRequired: TERMS_DOCUMENTS.every(d => d.required && d.version === TERMS_VERSION && d.sections.length > 0),
  full: checkAcceptance(JSON.stringify(full)),
  partial: checkAcceptance(JSON.stringify(partial)),
  empty: checkAcceptance(null),
  blank: checkAcceptance(''),
  corrupt: checkAcceptance('{not json'),
  array: checkAcceptance('[]'),
  tampered: checkAcceptance(JSON.stringify(tampered)),
  extra: checkAcceptance(JSON.stringify(extra)),
  stale: checkAcceptance(JSON.stringify(stale)),
  parsedFull: parseAcceptance(JSON.stringify(full)) !== null,
  parsedCorrupt: parseAcceptance('{not json'),
  assertThrows: (() => { try { assertCanProceed(checkAcceptance(null)); return false; } catch { return true; } })(),
  assertPasses: (() => { try { assertCanProceed(checkAcceptance(JSON.stringify(full))); return true; } catch { return false; } })(),
  dedupe: buildAcceptance([...ids, ...ids, 'bogus'], now).acceptances.length,
};

process.stdout.write(JSON.stringify(out));
`, 'utf8');

await build({
  entryPoints: [entry], bundle: true, platform: 'node', format: 'cjs', target: 'node18',
  outfile: bundle, logLevel: 'error', alias: { '@': path.join(root, 'src') },
  external: [], define: { 'process.env.NODE_ENV': JSON.stringify('production') },
});
const run = spawnSync(process.execPath, [bundle], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
rmSync(outDir, { recursive: true, force: true });
if (run.status !== 0) { console.error(String(run.stderr).slice(0, 1400)); process.exit(1); }
const d = JSON.parse(run.stdout);

let pass = 0, fail = 0;
function ok(name, cond, detail) {
  if (cond) { pass++; console.log('  ok    ' + name); }
  else { fail++; console.log('  FAIL  ' + name + (detail ? ' — ' + detail : '')); }
}

console.log('\n=== the documents exist and are complete ===');
ok('four required documents', d.docCount === 4, String(d.docCount));
ok('all are required and have body text', d.allRequired === true);
ok('all are at the current version', d.requiredCount === d.docCount);

console.log('\n=== full acceptance proceeds ===');
ok('full record proceeds', d.full.proceed === true, JSON.stringify(d.full).slice(0, 120));
ok('parse round-trips a valid record', d.parsedFull === true);
ok('assertCanProceed allows it', d.assertPasses === true);

console.log('\n=== every denial path fails closed ===');
ok('no record at all is denied', d.empty.proceed === false && d.empty.reason === 'none');
ok('empty string is denied', d.blank.proceed === false && d.blank.reason === 'none');
ok('malformed JSON is denied as corrupt', d.corrupt.proceed === false && d.corrupt.reason === 'corrupt');
ok('an array is denied', d.array.proceed === false);
ok('partial acceptance is denied', d.partial.proceed === false && d.partial.reason === 'incomplete');
ok('partial names the missing document', d.partial.missing.length === 1, String(d.partial.missing.length));
ok('stale version is denied', d.stale.proceed === false && d.stale.reason === 'stale');
ok('tampered timestamp is denied (hash chain)', d.tampered.proceed === false);
ok('forged extra acceptance is denied', d.extra.proceed === false);
ok('assertCanProceed throws on denial', d.assertThrows === true);

console.log('\n=== acceptance cannot be forged by repetition ===');
ok('duplicates and unknown ids collapse', d.dedupe === d.requiredCount, String(d.dedupe));


console.log('\n=== the rendered gate genuinely blocks ===');
{
  const uiDir = mkdtempSync(path.join(root, 'node_modules', '.termsui-'));
  const uiEntry = path.join(uiDir, 'entry.tsx');
  const uiBundle = path.join(uiDir, 'bundle.cjs');
  writeFileSync(uiEntry, `
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { TermsGate } from '@/modules/compliance/TermsGate';
import { checkAcceptance } from '@/modules/compliance/terms';

const state = {
  decision: checkAcceptance(null),
  checking: false,
  accept: () => true,
  revoke: () => {},
};
const html = renderToStaticMarkup(
  React.createElement(TermsGate, { uid: 'u1', email: 'a@b.com', state, onSignOut: () => {} }),
);
process.stdout.write('@@GATE@@' + html);
`, 'utf8');
  await build({
    entryPoints: [uiEntry], bundle: true, platform: 'node', format: 'cjs', target: 'node18',
    outfile: uiBundle, logLevel: 'error', alias: { '@': path.join(root, 'src') },
    external: ['react', 'react-dom', 'react/jsx-runtime', 'lucide-react'],
    define: { 'process.env.NODE_ENV': JSON.stringify('production') },
  });
  const uiRun = spawnSync(process.execPath, [uiBundle], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
  rmSync(uiDir, { recursive: true, force: true });
  const out = String(uiRun.stdout || '');
  const at = out.indexOf('@@GATE@@');
  if (uiRun.status !== 0 || at === -1) {
    console.error(String(uiRun.stderr).slice(0, 800));
    ok('the gate renders', false, 'no output');
  } else {
    const gate = out.slice(at + 8);
    ok('the gate renders', gate.length > 500);
    ok('all four documents are shown', (gate.match(/I have read and accept/g) || []).length === 4,
       String((gate.match(/I have read and accept/g) || []).length));
    const bi = gate.indexOf('Accept and continue');
    const buttonTag = gate.slice(gate.lastIndexOf('<button', bi), bi);
    ok('accept button is disabled initially', /disabled/.test(buttonTag));
    ok('the denial reason is displayed', /have not accepted these terms/i.test(gate));
    ok('the account is named', gate.includes('a@b.com'));
    ok('no skip or dismiss control exists', !/skip|dismiss|remind me later/i.test(gate));
    ok('there is a sign-out escape', /Sign out/.test(gate));
  }
}

console.log('\n=== this test can fail ===');
ok('a gate that let an empty record through would be caught', d.empty.proceed === false);
ok('a gate that ignored the hash chain would be caught', d.tampered.proceed === false);

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
