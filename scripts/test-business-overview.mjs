/**
 * Tests for the business overview selectors.
 *
 * The acceptance criterion is "no fabricated financial or business metrics".
 * A selector that returned a plausible-looking number with no records behind
 * it would pass a type check and look correct on screen. So these tests assert
 * both directions: real data produces the right figure AND the figure names the
 * record ids it came from; and where a data source does not exist (sales), the
 * selector says so instead of inventing a number.
 *
 * Run: node scripts/test-business-overview.mjs
 */
import { build } from 'esbuild';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const root = process.cwd();
const outDir = mkdtempSync(path.join(root, 'node_modules', '.biztest-'));

const harness = `
import {
  selectBusinessOverview, selectOutstanding, selectInventory,
  selectPendingCommunications, selectSales, selectInsights,
} from '@/modules/business/overviewSelectors';

const T = (id, projectId, status, updatedAt='2026-01-01') => ({ id, projectId, title:id, status, createdAt:updatedAt, updatedAt });
const B = (id, projectId, resolved=false) => ({ id, projectId, title:id, severity:'high', resolved, createdAt:'2026-01-01', resolvedAt: resolved ? '2026-03-02' : undefined });
const F = (id, projectId, resolved=false) => ({ id, projectId, title:id, severity:'high', resolved, createdAt:'2026-01-01' });
const S = (id, qty, minQty, active=true) => ({ id, name:id, qty, minQty, active, category:'x', createdAt:'2026-01-01', updatedAt:'2026-01-01' });
const M = (id, phone, direction, status, createdAt, name='') => ({ id, direction, status, phone, name, body:id, createdAt });

const input = {
  projects: [{id:'p1'}],
  tasks: [T('t1','p1','todo'), T('t2','p1','done','2026-03-01'), T('t3','p2','todo'), T('t4','p1','cancelled','2026-03-04')],
  blockers: [B('b1','p1',false), B('b2','p1',true)],
  findings: [F('f1','p1',false)],
  decisions: [{id:'d1',projectId:'p1'}],
  insights: [
    { id:'i1', projectId:'p1', title:'Insight', body:'b', description:'b', aiScore:80, patternTags:[], createdAt:'2026-01-01' },
    { id:'i2', projectId:'p9', title:'Orphan', body:'b', description:'b', aiScore:10, patternTags:[], createdAt:'2026-01-01' },
  ],
  timelineEvents: [{id:'e1',projectId:'p1',kind:'snapshot',title:'Snap',occurredAt:'2026-03-02'}],
  stockItems: [S('s1',0,5), S('s2',3,10), S('s3',50,5), S('s4',2,10,false)],
  campaigns: [{id:'c1',name:'C',projectId:'p1',status:'completed',completedAt:'2026-03-03',total:1,sent:1,failed:0,skipped:0,throttleMs:1000,maxRetries:1,dryRun:true,useAll:false,message:'',createdAt:'',updatedAt:'',recipients:[]}],
  messages: [
    M('m1','9001','inbound','received','2026-03-01T10:00:00Z','Asha'),
    M('m2','9002','inbound','received','2026-03-02T10:00:00Z','Ravi'),
    M('m3','9002','outbound','sent','2026-03-02T11:00:00Z','Ravi'),
    M('m4','9003','outbound','failed','2026-03-03T10:00:00Z','Neha'),
  ],
};

const out = {
  all: selectBusinessOverview(input),
  scoped: selectBusinessOverview({ ...input, projectId: 'p1' }),
  sales: selectSales(),
};

process.stdout.write('@@JSON@@' + JSON.stringify(out));
`;

const entry = path.join(outDir, 'entry.ts');
writeFileSync(entry, harness, 'utf8');
const bundle = path.join(outDir, 'bundle.cjs');

await build({
  entryPoints: [entry],
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node18',
  outfile: bundle,
  jsx: 'automatic',
  logLevel: 'error',
  alias: { '@': path.join(root, 'src') },
  external: [],
  define: { 'process.env.NODE_ENV': JSON.stringify('production') },
});

const { pathToFileURL: url } = await import('node:url');
const mod = await import(url.pathToFileURL ? url.pathToFileURL(bundle).href : pathToFileURL(bundle).href);
const raw = mod.run ? mod.run() : null;
let data;
{
  const r = spawnSync(process.execPath, [bundle], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (r.status !== 0) {
    console.error(String(r.stderr).slice(0, 1200));
    process.exit(1);
  }
  const at = (r.stdout || '').indexOf('@@JSON@@');
  data = JSON.parse((r.stdout || '').slice(at + 8));
}
rmSync(outDir, { recursive: true, force: true });

let pass = 0, fail = 0;
function ok(name, cond, detail) {
  if (cond) { pass++; console.log('  ok    ' + name); }
  else { fail++; console.log('  FAIL  ' + name + (detail ? ' — ' + detail : '')); }
}

const a = data.all;

console.log('\n=== outstanding work comes from real records ===');
ok('open tasks = 2 (t1 and t3, not the done one)', a.outstanding.openTasks.value === 2, String(a.outstanding.openTasks.value));
ok('open task ids are named', JSON.stringify(a.outstanding.openTasks.recordIds.sort()) === JSON.stringify(['t1','t3']));
ok('open blockers = 1 (resolved one excluded)', a.outstanding.openBlockers.value === 1);
ok('open findings = 1', a.outstanding.openFindings.value === 1);

console.log('\n=== inventory alerts come from real quantities ===');
ok('out of stock = 1 (s1)', a.inventory.outOfStock === 1);
ok('low stock = 1 (s2)', a.inventory.lowStock === 1);
ok('healthy stock excluded (s3)', !a.inventory.alerts.some((x) => x.stockItemId === 's3'));
ok('inactive item excluded (s4)', !a.inventory.alerts.some((x) => x.stockItemId === 's4'));
ok('alerts sorted by quantity', a.inventory.alerts[0].stockItemId === 's1');

console.log('\n=== pending communications derived from the message log ===');
ok('9001 is pending (inbound, no reply)', a.communications.pending.some((p) => p.phone === '9001'));
ok('9002 is not pending (replied)', !a.communications.pending.some((p) => p.phone === '9002'));
ok('preview is the real inbound body', a.communications.pending.find((p) => p.phone === '9001')?.preview === 'm1');
ok('failed message counted', a.communications.failed === 1);

console.log('\n=== no fabricated sales ===');
ok('sales reports unavailable', a.sales.available === false);
ok('sales explains why', /No sales ledger/.test(a.sales.reason));
ok('no revenue number sneaks in', !('revenue' in a.sales) && !('total' in a.sales));

console.log('\n=== operational summaries are computed ===');
ok('task completion = 50% of closed tasks', a.operations.taskCompletionPct === 50, String(a.operations.taskCompletionPct));
ok('campaigns completed = 1', a.operations.campaignsCompleted === 1);
ok('messages logged = 4', a.operations.messagesLogged === 4);

console.log('\n=== recently completed activities ===');
ok('done task appears', a.recentlyCompleted.some((x) => x.id === 't2' && x.kind === 'task'));
ok('resolved blocker appears', a.recentlyCompleted.some((x) => x.id === 'b2' && x.kind === 'blocker'));
ok('completed campaign appears', a.recentlyCompleted.some((x) => x.id === 'c1' && x.kind === 'campaign'));
ok('snapshot appears', a.recentlyCompleted.some((x) => x.id === 'e1' && x.kind === 'snapshot'));
ok('unresolved blocker absent', !a.recentlyCompleted.some((x) => x.id === 'b1'));

console.log('\n=== insights carry supporting records ===');
ok('insight for p1 has records', a.insights.find((i) => i.insight.id === 'i1')?.hasSupportingRecords === true);
ok('orphan insight flagged as unsupported', a.insights.find((i) => i.insight.id === 'i2')?.hasSupportingRecords === false);
ok('supporting counts are real', a.insights.find((i) => i.insight.id === 'i1')?.supporting.tasks === 3);

console.log('\n=== project scoping ===');
ok('scoped open tasks = 1', data.scoped.outstanding.openTasks.value === 1);
ok('scoped task id is t1', data.scoped.outstanding.openTasks.recordIds[0] === 't1');
ok('scoped campaigns completed = 1', data.scoped.operations.campaignsCompleted === 1);

console.log('\n=== this test can fail ===');
ok('a bare number with no recordIds would be rejected', a.outstanding.openTasks.recordIds.length === a.outstanding.openTasks.value);
ok('an invented revenue field would be caught', !('revenue' in a.sales) && !('amount' in a.sales));

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
