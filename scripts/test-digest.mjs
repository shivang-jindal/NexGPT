/**
 * Tests for the daily operations digest.
 *
 * A digest is only worth sharing if every line in it is true. So these check
 * that real records produce the right sections and counts, that the quiet case
 * says so instead of padding, and that the export carries the same facts as
 * the object - plus the limits, so a reader cannot mistake an estimate for a
 * measurement.
 *
 * Run: node scripts/test-digest.mjs
 */
import { build } from 'esbuild';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';

const root = process.cwd();
const outDir = mkdtempSync(path.join(root, 'node_modules', '.digesttest-'));

const harness = `
import { buildDailyDigest, digestToMarkdown } from '@/modules/business/digest';

const NOW = '2026-02-01T12:00:00.000Z';
const item = (over = {}) => ({
  id: 'i1', name: 'Cotton Saree', category: 'Saree', type: 'single', unit: 'pcs',
  qty: 10, minQty: 5, tags: [], active: true,
  createdAt: '2026-01-01', updatedAt: '2026-01-01', ...over,
});
const log = (over = {}) => ({
  id: 'l1', stockItemId: 'o1', stockItemName: 'Out Saree', action: 'out', field: 'qty',
  oldValue: '5', newValue: '0', delta: -5, changedBy: 'Asha', source: 'manual',
  createdAt: '2026-01-31T00:00:00.000Z', ...over,
});
const msg = (over = {}) => ({
  id: 'm1', direction: 'inbound', phone: '+919876543210', name: 'Priya',
  body: 'Do you have blue sarees?', status: 'received',
  createdAt: '2026-01-31T06:00:00.000Z', ...over,
});

const input = {
  now: NOW,
  stockItems: [
    item({ id: 'o1', name: 'Out Saree', qty: 0, minQty: 5 }),
    item({ id: 'l1', name: 'Low Lehenga', qty: 3, minQty: 10, costPrice: 100 }),
    item({ id: 'f1', name: 'Fast Mover', qty: 5, minQty: 1 }),
    item({ id: 'h1', name: 'Healthy Kurta', qty: 50, minQty: 5 }),
  ],
  stockChangeLogs: [
    log({ id: 'o0', action: 'in', delta: 10, oldValue: '0', newValue: '10', createdAt: '2026-01-02T00:00:00.000Z' }),
    log({ id: 'o1', delta: -5, createdAt: '2026-01-31T00:00:00.000Z' }),
    log({ id: 'f0', stockItemId: 'f1', stockItemName: 'Fast Mover', action: 'in', delta: 50, createdAt: '2026-01-02T00:00:00.000Z' }),
    log({ id: 'f1', stockItemId: 'f1', stockItemName: 'Fast Mover', delta: -40, createdAt: '2026-01-31T00:00:00.000Z' }),
  ],
  restockEntries: [
    { id: 'e1', stockItemId: 'l1', stockItemName: 'Low Lehenga', unit: 'pcs', qty: 20, status: 'needed', createdAt: NOW, updatedAt: NOW },
    { id: 'e2', stockItemId: 'h1', stockItemName: 'Healthy Kurta', unit: 'pcs', qty: 5, status: 'ordered', createdAt: NOW, updatedAt: NOW },
  ],
  messages: [
    msg({ id: 'm1' }),
    msg({ id: 'm2', direction: 'outbound', status: 'failed', phone: '+919812345678', name: 'Ravi', body: 'Your order', error: 'Bridge not linked', createdAt: '2026-01-31T08:00:00.000Z' }),
  ],
  prompts: [
    { id: 'p1', chatId: 'c', phone: '+919876543210', stockItemId: 'o1', stockItemName: 'Out Saree', incomingMessage: 'Do you have blue sarees?', ruleId: 'r1', pending: true, replySent: false, createdAt: NOW },
    { id: 'p2', chatId: 'c', phone: '+919876543210', stockItemId: 'o1', stockItemName: 'Out Saree', incomingMessage: 'old', ruleId: 'r1', pending: false, replySent: true, createdAt: NOW },
  ],
  campaigns: [
    { id: 'c1', name: 'Draft campaign', status: 'draft', total: 0, sent: 0, failed: 0, skipped: 0, throttleMs: 1000, maxRetries: 1, dryRun: true, useAll: false, message: '', createdAt: NOW, updatedAt: NOW, recipients: [] },
  ],
  responseTargetHours: 24,
};

const full = buildDailyDigest(input);
const quiet = buildDailyDigest({
  now: NOW, stockItems: [], stockChangeLogs: [], restockEntries: [],
  messages: [], prompts: [], campaigns: [],
});
const md = digestToMarkdown(full);
const mdAgain = digestToMarkdown(buildDailyDigest(input));

const section = (dg, id) => dg.sections.find((s) => s.id === id);

process.stdout.write('@@JSON@@' + JSON.stringify({
  full: {
    date: full.date, headline: full.headline, attention: full.attentionCount,
    ids: full.sections.map((s) => s.id),
    counts: Object.fromEntries(full.sections.map((s) => [s.id, s.count])),
    stockLines: section(full, 'stock').lines,
    forecastLines: section(full, 'forecast').lines,
    forecastTitle: section(full, 'forecast').title,
    restockLines: section(full, 'restock').lines,
    followLines: section(full, 'followups').lines,
    messageLines: section(full, 'messages').lines,
    promptLines: section(full, 'prompts').lines,
    limits: full.limits,
  },
  quiet: {
    headline: quiet.headline, attention: quiet.attentionCount,
    everySectionEmpty: quiet.sections.every((s) => s.lines.length === 0),
    empties: quiet.sections.map((s) => s.empty),
  },
  md,
  deterministic: md === mdAgain,
}));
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
  logLevel: 'error',
  alias: { '@': path.join(root, 'src') },
  define: { 'process.env.NODE_ENV': JSON.stringify('production') },
});
const r = spawnSync(process.execPath, [bundle], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
rmSync(outDir, { recursive: true, force: true });
if (r.status !== 0) {
  console.error(String(r.stderr).slice(0, 1600));
  process.exit(1);
}
const at = (r.stdout || '').indexOf('@@JSON@@');
const d = JSON.parse((r.stdout || '').slice(at + 8));

let pass = 0;
let fail = 0;
function ok(name, cond, detail) {
  if (cond) {
    pass++;
    console.log('  ok    ' + name);
  } else {
    fail++;
    console.log('  FAIL  ' + name + (detail ? ' — ' + detail : ''));
  }
}

const f = d.full;

console.log('\n=== the digest names what needs attention ===');
ok('six things need attention', f.attention === 6, String(f.attention));
ok('the headline counts them', f.headline.startsWith('6 things need attention'), f.headline);
ok('it names out of stock', f.headline.includes('1 item out of stock'), f.headline);
ok('it names items running out', f.headline.includes('1 item running out soon'), f.headline);
ok('it names overdue replies', f.headline.includes('1 overdue reply'), f.headline);
ok('it names waiting decisions', f.headline.includes('1 decision waiting'), f.headline);
ok('it names failed sends', f.headline.includes('1 failed send'), f.headline);
ok('the date is the local day', f.date === '2026-02-01', f.date);

console.log('\n=== every section is backed by records ===');
ok('six sections, in a fixed order', f.ids.join(',') === 'stock,forecast,restock,followups,messages,prompts', f.ids.join(','));
ok('stock reports the out and low items', f.counts.stock === 2, String(f.counts.stock));
ok('the out item is named first', f.stockLines[0].label.includes('Out Saree'), JSON.stringify(f.stockLines));
ok('the low item carries its quantity', f.stockLines[1].label.includes('3 pcs left'), f.stockLines[1].label);
ok('the healthy item is not reported', !f.stockLines.some((l) => l.label.includes('Healthy Kurta')));
ok('the forecast names its lead time', f.forecastTitle.includes('7-day lead time'), f.forecastTitle);
ok('the forecast reports the projected item', f.forecastLines.some((l) => l.label.includes('Out Saree')), JSON.stringify(f.forecastLines));
ok('the forecast reports the fast mover', f.forecastLines.some((l) => l.label.includes('Fast Mover')), JSON.stringify(f.forecastLines));
ok('the forecast admits its confidence', f.forecastLines.some((l) => l.detail.includes('confidence')), JSON.stringify(f.forecastLines));
ok('the restock queue counts both open lines', f.counts.restock === 2, String(f.counts.restock));
ok('and prices them from recorded cost', f.restockLines.some((l) => l.label.includes('₹2,000')), JSON.stringify(f.restockLines));
ok('an unpriced line is admitted', f.restockLines.some((l) => l.detail && l.detail.includes('partial')), JSON.stringify(f.restockLines));
ok('the customer reply names who waited', f.followLines[0].label.includes('Priya'), JSON.stringify(f.followLines));
ok('and says it is overdue', f.followLines[0].label.includes('overdue'), f.followLines[0].label);
ok('a failed send is named', f.messageLines.some((l) => l.label.includes('Ravi')), JSON.stringify(f.messageLines));
ok('a draft campaign is mentioned', f.messageLines.some((l) => l.label.includes('draft campaign')), JSON.stringify(f.messageLines));
ok('only pending decisions appear', f.promptLines.length === 1, String(f.promptLines.length));
ok('and the incoming message is quoted', f.promptLines[0].label.includes('Do you have blue sarees?'), f.promptLines[0].label);

console.log('\n=== the quiet day is honest, not padded ===');
ok('nothing to report is stated', d.quiet.headline === 'Nothing needs attention today.', d.quiet.headline);
ok('the count is zero', d.quiet.attention === 0);
ok('every section is empty', d.quiet.everySectionEmpty === true);
ok('every empty section explains itself', d.quiet.empties.every((e) => typeof e === 'string' && e.length > 10), JSON.stringify(d.quiet.empties));

console.log('\n=== the shareable export carries the same facts ===');
ok('it starts with a dated heading', d.md.startsWith('# Daily operations digest — 2026-02-01'), d.md.slice(0, 60));
ok('the headline is in it', d.md.includes('6 things need attention'));
ok('each section is in it', ['## Stock', '## Run-out forecast', '## Purchase queue', '## Customer replies', '## Message health', '## Operator decisions'].every((h) => d.md.includes(h)));
ok('real item names are in it', d.md.includes('Out Saree') && d.md.includes('Low Lehenga'));
ok('the limits are printed', d.md.includes('What this digest cannot see'));
ok('it says there is no sales ledger', d.md.includes('No sales, orders or revenue'));
ok('it says run-out dates are estimates', d.md.includes('estimates from recorded stock movements'));
ok('no sales section is invented', !d.md.includes('## Sales') && !d.md.includes('## Revenue'));
ok('the same input produces the same digest', d.deterministic === true);

console.log('\n=== this test can fail ===');
ok('a digest that ignored stock would be caught', f.counts.stock === 2);
ok('a digest that invented a rate would be caught', f.forecastLines.every((l) => l.detail.includes('/day from')));
ok('a digest that hid its limits would be caught', f.limits.length === 3);

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
