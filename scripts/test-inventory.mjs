/**
 * Tests for the inventory queries and the restock queue rules.
 *
 * Both modules are pure, so they are bundled and executed directly - no
 * browser, no store, no React. The assertions check both directions where it
 * matters: a filter that keeps the right rows AND drops the wrong ones, a
 * valuation that includes real quantities AND admits what it could not price.
 *
 * Run: node scripts/test-inventory.mjs
 */
import { build } from 'esbuild';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';

const root = process.cwd();
const outDir = mkdtempSync(path.join(root, 'node_modules', '.invtest-'));

const harness = `
import {
  isLowStock, matchesSearch, filterStockItems, stockCategories, stockValuation,
  stockCsv, formatMoney, EMPTY_FILTERS,
} from '@/modules/inventory/inventoryQuery';
import {
  suggestReorderQty, activeEntryFor, restockCandidates, summariseRestock,
  canTransition, resolveReceivedQty, isActiveRestock,
} from '@/modules/inventory/restock';

const item = (over = {}) => ({
  id: 'i1', name: 'Cotton Saree', category: 'Saree Sets', type: 'single', unit: 'pcs',
  qty: 10, minQty: 5, tags: [], active: true,
  createdAt: '2026-01-01', updatedAt: '2026-01-01', ...over,
});
const entry = (over = {}) => ({
  id: 'e1', stockItemId: 'i1', stockItemName: 'Cotton Saree', unit: 'pcs', qty: 20,
  status: 'needed', createdAt: '2026-01-01', updatedAt: '2026-01-01', ...over,
});

const items = [
  item({ id: 'a', name: 'Cotton Saree', code: 'CS-1', category: 'Saree', tags: ['cotton'], qty: 2, minQty: 5, costPrice: 100, sellingPrice: 150 }),
  item({ id: 'b', name: 'Silk Lehenga', code: 'SL-2', category: 'Lehenga', qty: 40, minQty: 5, costPrice: 500, sellingPrice: 800 }),
  item({ id: 'c', name: 'Old Stock', category: 'Saree', qty: 0, minQty: 2, active: false }),
  item({ id: 'd', name: 'Unpriced Roll', category: 'Fabric', unit: 'rolls', qty: 3, minQty: 1 }),
];

const entries = [
  entry({ id: 'e1', stockItemId: 'a', status: 'needed', qty: 10 }),
  entry({ id: 'e2', stockItemId: 'b', status: 'ordered', qty: 5 }),
  entry({ id: 'e3', stockItemId: 'd', status: 'received', qty: 1 }),
];

const out = {
  low: {
    atMin: isLowStock(item({ qty: 5, minQty: 5 })),
    above: isLowStock(item({ qty: 6, minQty: 5 })),
    inactive: isLowStock(item({ qty: 0, minQty: 5, active: false })),
  },
  search: {
    empty: matchesSearch(item(), ''),
    twoTerms: matchesSearch(items[0], 'cotton saree'),
    oneMiss: matchesSearch(items[0], 'cotton lehenga'),
    byCode: matchesSearch(items[0], 'cs-1'),
    byTag: matchesSearch(items[0], 'COTTON'),
    ignoredInactive: matchesSearch(items[0], 'nothing-here'),
  },
  filtered: {
    allActive: filterStockItems(items, EMPTY_FILTERS).map((i) => i.id),
    includeInactive: filterStockItems(items, { ...EMPTY_FILTERS, activeOnly: false }).map((i) => i.id),
    lowOnly: filterStockItems(items, { ...EMPTY_FILTERS, lowOnly: true }).map((i) => i.id),
    category: filterStockItems(items, { ...EMPTY_FILTERS, category: 'Saree' }).map((i) => i.id),
    search: filterStockItems(items, { ...EMPTY_FILTERS, search: 'lehenga' }).map((i) => i.id),
  },
  categories: stockCategories(items),
  valuation: stockValuation(items),
  inactiveValuation: stockValuation([items[2]]),
  csv: stockCsv([item({ id: 'x', name: 'A, "quoted" name', tags: ['t1', 't2'] })]),
  money: formatMoney(1234567.5),

  suggest: {
    withMax: suggestReorderQty(item({ qty: 2, minQty: 5, maxQty: 30 })),
    withoutMax: suggestReorderQty(item({ qty: 2, minQty: 5 })),
    alreadyFull: suggestReorderQty(item({ qty: 100, minQty: 5, maxQty: 30 })),
    noMin: suggestReorderQty(item({ qty: 0, minQty: 0, maxQty: undefined })),
  },
  entries: {
    activeNeeded: isActiveRestock(entry()),
    activeOrdered: isActiveRestock(entry({ status: 'ordered' })),
    receivedNotActive: isActiveRestock(entry({ status: 'received' })),
    found: activeEntryFor(entries, 'a')?.id ?? null,
    receivedIgnored: activeEntryFor(entries, 'd') ?? null,
    none: activeEntryFor(entries, 'nope') ?? null,
  },
  candidates: restockCandidates(items, entries).map((i) => i.id),
  candidatesUnqueued: restockCandidates(items, []).map((i) => i.id),
  summary: summariseRestock(entries, items),
  summaryUnpriced: summariseRestock([entry({ id: 'e9', stockItemId: 'd', status: 'needed', qty: 4 })], items),
  transitions: {
    neededToOrdered: canTransition('needed', 'ordered'),
    neededToReceived: canTransition('needed', 'received'),
    orderedToReceived: canTransition('ordered', 'received'),
    orderedToCancelled: canTransition('ordered', 'cancelled'),
    receivedToOrdered: canTransition('received', 'ordered'),
    cancelledToNeeded: canTransition('cancelled', 'needed'),
  },
  receivedQty: {
    default: resolveReceivedQty(entry({ qty: 7 })),
    explicit: resolveReceivedQty(entry(), 12),
    negative: resolveReceivedQty(entry(), -4),
    fraction: resolveReceivedQty(entry(), 3.9),
    notANumber: resolveReceivedQty(entry({ qty: 7 }), Number.NaN),
  },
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

console.log('\n=== low stock is a real condition, not a zero check ===');
ok('at the minimum counts as low', d.low.atMin === true);
ok('one above the minimum is not low', d.low.above === false);
ok('an inactive item is not actionable', d.low.inactive === false);

console.log('\n=== search spans every identifying field ===');
ok('an empty search keeps everything', d.search.empty === true);
ok('all terms must match', d.search.twoTerms === true);
ok('a missing term rejects', d.search.oneMiss === false);
ok('codes are searchable, case-insensitively', d.search.byCode === true);
ok('tags are searchable', d.search.byTag === true);
ok('unrelated text rejects', d.search.ignoredInactive === false);

console.log('\n=== filters keep the right rows and drop the wrong ones ===');
ok('inactive hidden by default', d.filtered.allActive.join(',') === 'a,b,d', d.filtered.allActive.join(','));
ok('inactive can be shown', d.filtered.includeInactive.join(',') === 'a,b,c,d');
ok('low-only keeps the low item, not the healthy one', d.filtered.lowOnly.join(',') === 'a', d.filtered.lowOnly.join(','));
ok('category filter is exact', d.filtered.category.join(',') === 'a', d.filtered.category.join(','));
ok('search filter composes', d.filtered.search.join(',') === 'b');

console.log('\n=== categories ===');
ok('distinct and sorted', d.categories.join(',') === 'Fabric,Lehenga,Saree', d.categories.join(','));

console.log('\n=== valuation counts real quantities and admits gaps ===');
ok('units summed across active items', d.valuation.units === 45, String(d.valuation.units));
ok('cost value = 2*100 + 40*500', d.valuation.costValue === 20200, String(d.valuation.costValue));
ok('retail value = 2*150 + 40*800', d.valuation.retailValue === 32300, String(d.valuation.retailValue));
ok('margin is retail minus cost', d.valuation.potentialMargin === 12100, String(d.valuation.potentialMargin));
ok('one active item has no cost price', d.valuation.unpriced === 1, String(d.valuation.unpriced));
ok('an inactive item contributes nothing', d.inactiveValuation.units === 0);

console.log('\n=== CSV export ===');
ok('header row is present', d.csv.split('\n')[0].startsWith('id,name,code'));
ok('commas and quotes are escaped', d.csv.includes('"A, ""quoted"" name"'), d.csv.split('\n')[1]);
ok('array fields are joined', d.csv.includes('t1 | t2'));
ok('money formats with Indian grouping', d.money === '₹12,34,567.5', d.money);

console.log('\n=== reorder suggestion ===');
ok('tops up to max when set', d.suggest.withMax === 28, String(d.suggest.withMax));
ok('doubles the minimum otherwise', d.suggest.withoutMax === 8, String(d.suggest.withoutMax));
ok('never suggests a negative quantity', d.suggest.alreadyFull === 1, String(d.suggest.alreadyFull));
ok('a zero-minimum item still gets one unit', d.suggest.noMin === 1, String(d.suggest.noMin));

console.log('\n=== open entries ===');
ok('needed is active', d.entries.activeNeeded === true);
ok('ordered is active', d.entries.activeOrdered === true);
ok('received is history', d.entries.receivedNotActive === false);
ok('lookup finds the open entry', d.entries.found === 'e1');
ok('a received entry is not returned as open', d.entries.receivedIgnored === null);
ok('an item with no entry returns nothing', d.entries.none === null);

console.log('\n=== candidates ===');
ok('queued and inactive items are excluded', d.candidates.length === 0, d.candidates.join(','));
ok('without a queue the low active item is suggested', d.candidatesUnqueued.join(',') === 'a', d.candidatesUnqueued.join(','));

console.log('\n=== summary ===');
ok('one line still to order', d.summary.needed === 1, String(d.summary.needed));
ok('one line on order', d.summary.ordered === 1, String(d.summary.ordered));
ok('units needed counted', d.summary.unitsNeeded === 10, String(d.summary.unitsNeeded));
ok('units ordered counted', d.summary.unitsOrdered === 5, String(d.summary.unitsOrdered));
ok('cost estimated from real prices', d.summary.estimatedCost === 3500, String(d.summary.estimatedCost));
ok('every open line here is priced', d.summary.unpriced === 0, String(d.summary.unpriced));
ok('an unpriced open line is admitted, not costed at zero', d.summaryUnpriced.unpriced === 1 && d.summaryUnpriced.estimatedCost === 0, JSON.stringify(d.summaryUnpriced));

console.log('\n=== status transitions ===');
ok('needed -> ordered', d.transitions.neededToOrdered === true);
ok('needed -> received is refused (must be ordered first)', d.transitions.neededToReceived === false);
ok('ordered -> received', d.transitions.orderedToReceived === true);
ok('ordered -> cancelled', d.transitions.orderedToCancelled === true);
ok('received is terminal', d.transitions.receivedToOrdered === false);
ok('cancelled is terminal', d.transitions.cancelledToNeeded === false);

console.log('\n=== received quantity ===');
ok('defaults to the ordered amount', d.receivedQty.default === 7);
ok('an explicit amount wins', d.receivedQty.explicit === 12);
ok('a negative is clamped to zero', d.receivedQty.negative === 0);
ok('a fraction is floored', d.receivedQty.fraction === 3);
ok('NaN falls back to the ordered amount', d.receivedQty.notANumber === 7);

console.log('\n=== this test can fail ===');
ok('a filter that returned everything would be caught', d.filtered.lowOnly.length === 1);
ok('a valuation that priced everything would be caught', d.valuation.unpriced === 1);
ok('a permissive transition map would be caught', d.transitions.receivedToOrdered === false);

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
