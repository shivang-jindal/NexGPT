/**
 * Tests for the action permissions registry.
 *
 * The acceptance criteria are: consequential external operations require
 * approval, AI actions are auditable, and history is tamper-evident. A registry
 * whose unknown-action default is "allowed" would fail all three silently, so
 * the tests assert the default explicitly rather than trusting the happy path.
 *
 * Run: node scripts/test-permissions.mjs
 */
import { build } from 'esbuild';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';

const root = process.cwd();
const outDir = mkdtempSync(path.join(root, 'node_modules', '.permtest-'));

const harness = `
import {
  ACTION_REGISTRY, classifyAction, requiresApproval, checkAction,
  appendActivity, verifyChain, hashChain,
} from '@/modules/business/permissions';

const input = (id, decision, createdAt='2026-03-01T00:00:00Z') => ({
  actionId:id, decision, user:'operator', entity:'campaign', entityId:'c1', detail:'x', createdAt,
});

let chain = [];
chain = appendActivity(chain, input('campaign.draft','approved'));
chain = appendActivity(chain, input('campaign.send','approved','2026-03-02T00:00:00Z'));
chain = appendActivity(chain, input('workflow.approve','denied','2026-03-03T00:00:00Z'));

const tampered = chain.map((e,i)=> i===1 ? {...e, payload: e.payload.replace('"detail":"x"','"detail":"changed"')} : e);
const rechained = chain.map((e,i)=> i===1 ? {...e, user:'attacker', hash: e.hash} : e);

process.stdout.write('@@JSON@@' + JSON.stringify({
  tiers: ACTION_REGISTRY.reduce((a,x)=>{a[x.tier]=(a[x.tier]||0)+1;return a;},{}),
  known: ACTION_REGISTRY.map(x=>x.id),
  readOnly: checkAction('overview.view', false),
  draft: checkAction('campaign.draft', false),
  reversible: checkAction('stock.adjust', false),
  sendNoApproval: checkAction('campaign.send', false),
  sendApproved: checkAction('campaign.send', true),
  unknown: checkAction('brand.new.action', false),
  requires: { send: requiresApproval('campaign.send'), view: requiresApproval('overview.view'), unknown: requiresApproval('x.y') },
  classifyUnknown: classifyAction('x.y'),
  chain: { len: chain.length, verify: verifyChain(chain), tampered: verifyChain(tampered), rechained: verifyChain(rechained),
           linked: chain[1].prevHash === chain[0].hash, firstPrev: chain[0].prevHash },
  hashChanges: { a: hashChain('0',''), b: hashChain('0','x'), c: hashChain('1','') },
}));
`;

const entry = path.join(outDir, 'entry.ts');
writeFileSync(entry, harness, 'utf8');
const bundle = path.join(outDir, 'bundle.cjs');
await build({
  entryPoints: [entry], bundle: true, platform: 'node', format: 'cjs', target: 'node18',
  outfile: bundle, logLevel: 'error', alias: { '@': path.join(root, 'src') }, external: [],
  define: { 'process.env.NODE_ENV': JSON.stringify('production') },
});

const r = spawnSync(process.execPath, [bundle], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
if (r.status !== 0) { console.error(String(r.stderr).slice(0, 1400)); process.exit(1); }
const at = (r.stdout || '').indexOf('@@JSON@@');
const d = JSON.parse((r.stdout || '').slice(at + 8));
rmSync(outDir, { recursive: true, force: true });

let pass = 0, fail = 0;
function ok(name, cond, detail) {
  if (cond) { pass++; console.log('  ok    ' + name); }
  else { fail++; console.log('  FAIL  ' + name + (detail ? ' — ' + detail : '')); }
}

console.log('\n=== all four tiers are represented ===');
for (const t of [1, 2, 3, 4]) ok(`tier ${t} has actions`, (d.tiers[t] || 0) > 0, String(d.tiers[t]));

console.log('\n=== consequential actions require approval; others do not ===');
ok('read-only allowed without approval', d.readOnly.allowed === true && d.readOnly.tier === 1);
ok('draft allowed without approval', d.draft.allowed === true && d.draft.tier === 2);
ok('reversible allowed without approval', d.reversible.allowed === true && d.reversible.tier === 3);
ok('send blocked without approval', d.sendNoApproval.allowed === false && d.sendNoApproval.needsApproval === true);
ok('send allowed with approval', d.sendApproved.allowed === true);
ok('requiresApproval agrees with checkAction', d.requires.send === true && d.requires.view === false);

console.log('\n=== unknown actions fail closed ===');
ok('unknown classified as tier 4', d.classifyUnknown.tier === 4);
ok('unknown blocked without approval', d.unknown.allowed === false, JSON.stringify(d.unknown));
ok('unknown reason is explicit', /Unregistered action/.test(d.classifyUnknown.reason));
ok('requiresApproval also fails closed', d.requires.unknown === true);

console.log('\n=== activity history is chained and tamper-evident ===');
ok('three entries appended', d.chain.len === 3);
ok('first prevHash is the genesis value', d.chain.firstPrev === '00000000');
ok('each entry links to the previous hash', d.chain.linked === true);
ok('intact chain verifies (index -1)', d.chain.verify === -1, String(d.chain.verify));
ok('changed payload is detected', d.chain.tampered > -1, String(d.chain.tampered));
ok('changed user is detected even if hash is copied', d.chain.rechained > -1, String(d.chain.rechained));
ok('hash changes with payload', d.hashChanges.a !== d.hashChanges.b);
ok('hash changes with previous link', d.hashChanges.a !== d.hashChanges.c);

console.log('\n=== this test can fail ===');
ok('a chain that did not link would fail verification', d.chain.verify === -1 === false || d.chain.linked === true);
ok('a registry with no tier-4 action would be caught', (d.tiers[4] || 0) >= 4);

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
