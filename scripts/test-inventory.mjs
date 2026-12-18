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
import {
  consumptionEstimate, daysOfCover, forecastRestock, summariseForecast, formatDaysOfCover,
} from '@/modules/inventory/forecast';
import {
  describeChange, filterChangeLogs, distinctValues, changeLogStats, changeLogCsv,
  EMPTY_CHANGE_FILTERS,
} from '@/modules/inventory/changeLog';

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

/* ---- forecast fixtures ---------------------------------------------- */

const NOW = '2026-02-01T00:00:00.000Z';
const fopts = { now: NOW, windowDays: 30, leadTimeDays: 7, reviewDays: 14 };
const log = (over = {}) => ({
  id: 'l1', stockItemId: 'a', stockItemName: 'Cotton Saree', action: 'out', field: 'qty',
  oldValue: '10', newValue: '8', delta: -2, reason: '', changedBy: 'Op', source: 'manual',
  createdAt: '2026-01-20T00:00:00.000Z', ...over,
});
const forecastItems = [
  item({ id: 'a', name: 'Critical Saree', qty: 10, minQty: 2, unit: 'pcs' }),
  item({ id: 'b', name: 'Watch Lehenga', qty: 30, minQty: 2 }),
  item({ id: 'c', name: 'Gone Kurta', qty: 0, minQty: 2 }),
  item({ id: 'd', name: 'Quiet Item', qty: 3, minQty: 5 }),
  item({ id: 'e', name: 'Retired Item', qty: 1, minQty: 0, active: false }),
  item({ id: 'f', name: 'Plenty Item', qty: 100, minQty: 1 }),
];
const forecastLogs = [
  // a: 30 units out over 12 observed days (first record Jan 20) = 2.5/day
  log({ id: 'a0', stockItemId: 'a', action: 'in', delta: 50, oldValue: '0', newValue: '50', createdAt: '2026-01-20T00:00:00.000Z' }),
  log({ id: 'a1', stockItemId: 'a', delta: -10, createdAt: '2026-01-25T00:00:00.000Z' }),
  log({ id: 'a2', stockItemId: 'a', delta: -20, createdAt: '2026-01-31T00:00:00.000Z' }),
  // a: outside the window, must not count
  log({ id: 'a3', stockItemId: 'a', delta: -100, createdAt: '2025-12-01T00:00:00.000Z' }),
  // a: deletion is not trade, must not count
  log({ id: 'a4', stockItemId: 'a', action: 'delete', delta: -500, createdAt: '2026-01-28T00:00:00.000Z' }),
  // b: 30 units over 30 observed days = 1/day -> 30 days cover
  log({ id: 'b0', stockItemId: 'b', action: 'in', delta: 30, createdAt: '2026-01-02T00:00:00.000Z' }),
  log({ id: 'b1', stockItemId: 'b', delta: -30, createdAt: '2026-01-31T00:00:00.000Z' }),
  // c: out of stock, 1/day
  log({ id: 'c0', stockItemId: 'c', action: 'in', delta: 5, createdAt: '2026-01-02T00:00:00.000Z' }),
  log({ id: 'c1', stockItemId: 'c', delta: -5, createdAt: '2026-01-31T00:00:00.000Z' }),
  // e: inactive item still has movement, but must not be forecast
  log({ id: 'e1', stockItemId: 'e', delta: -1, createdAt: '2026-01-31T00:00:00.000Z' }),
  // f: plenty on hand, healthy -> filtered out
  log({ id: 'f0', stockItemId: 'f', action: 'in', delta: 100, createdAt: '2026-01-02T00:00:00.000Z' }),
  log({ id: 'f1', stockItemId: 'f', delta: -1, createdAt: '2026-01-31T00:00:00.000Z' }),
];
const forecast = forecastRestock(forecastItems, entries, forecastLogs, fopts);

/* ---- change log fixtures -------------------------------------------- */

const snapshot = (o) => JSON.stringify(o);
const cLog = (over = {}) => ({
  id: 'cl1', stockItemId: 'a', stockItemName: 'Cotton Saree', action: 'update', field: 'other',
  oldValue: null, newValue: null, delta: 0, reason: '', changedBy: 'Asha', source: 'manual',
  createdAt: '2026-02-01T10:00:00.000Z', ...over,
});
const changeLogs = [
  cLog({
    id: 'c1',
    oldValue: snapshot({ qty: 120, costPrice: 850, name: 'Saree' }),
    newValue: snapshot({ qty: 118, costPrice: 900, name: 'Saree' }),
    reason: 'Supplier price rise', changedBy: 'Asha',
  }),
  cLog({ id: 'c2', action: 'create', field: 'other', oldValue: null,
    newValue: snapshot({ qty: 5, unit: 'pcs', name: 'New Kurta' }), stockItemId: 'n1',
    stockItemName: 'New Kurta', changedBy: 'Ravi', reason: 'Created', createdAt: '2026-01-15T10:00:00.000Z' }),
  cLog({ id: 'c3', action: 'out', field: 'qty', oldValue: '10', newValue: '7', delta: -3,
    stockItemName: 'Cotton Saree', changedBy: 'Asha', source: 'whatsapp_auto_reply',
    reason: 'Sold at counter', createdAt: '2026-02-01T11:00:00.000Z' }),
  cLog({ id: 'c4', action: 'delete', field: 'other', oldValue: snapshot({ qty: 2, unit: 'set' }),
    newValue: null, stockItemId: 'old', stockItemName: 'Old Set', changedBy: 'Ravi', reason: 'Discontinued',
    createdAt: '2026-01-10T10:00:00.000Z' }),
];
const statsNow = new Date('2026-02-01T18:00:00.000Z');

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

  forecast: {
    none: consumptionEstimate([], 'a', fopts),
    a: consumptionEstimate(forecastLogs, 'a', fopts),
    outsideWindowIgnored: consumptionEstimate(
      [log({ id: 'old', stockItemId: 'a', action: 'in', delta: 10, createdAt: '2025-11-01T00:00:00.000Z' }),
       log({ id: 'new', stockItemId: 'a', delta: -10, createdAt: '2026-01-31T00:00:00.000Z' })],
      'a', fopts),    floorOneDay: consumptionEstimate(
      [log({ id: 'h1', stockItemId: 'a', action: 'in', delta: 10, createdAt: '2026-01-31T12:00:00.000Z' }),
       log({ id: 'h2', stockItemId: 'a', delta: -10, createdAt: '2026-01-31T18:00:00.000Z' })],
      'a', fopts),
    medium: consumptionEstimate([
      log({ id: 'm0', stockItemId: 'a', action: 'in', delta: 20, createdAt: '2026-01-10T00:00:00.000Z' }),
      log({ id: 'm1', stockItemId: 'a', delta: -5, createdAt: '2026-01-15T00:00:00.000Z' }),
      log({ id: 'm2', stockItemId: 'a', delta: -5, createdAt: '2026-01-20T00:00:00.000Z' }),
      log({ id: 'm3', stockItemId: 'a', delta: -5, createdAt: '2026-01-25T00:00:00.000Z' }),
    ], 'a', fopts),
    high: consumptionEstimate(
      Array.from({ length: 9 }, (_, k) => log({
        id: 'hi' + k, stockItemId: 'a', action: k === 0 ? 'in' : 'out',
        delta: k === 0 ? 100 : -2, createdAt: new Date(Date.UTC(2026, 0, k + 1)).toISOString(),
      })), 'a', fopts),
    cover: {
      normal: daysOfCover(50, 2.5),
      noRate: daysOfCover(50, 0),
      negativeQty: daysOfCover(-4, 2),
    },
    coverLabel: {
      unknown: formatDaysOfCover(null),
      out: formatDaysOfCover(0),
      underOne: formatDaysOfCover(0.4),
      one: formatDaysOfCover(1),
      many: formatDaysOfCover(4.4),
    },
  },

  forecastRows: forecast.map((r) => ({
    id: r.stockItemId, urgency: r.urgency, days: r.daysOfCover === null ? null : Math.round(r.daysOfCover * 100) / 100,
    suggested: r.suggestedQty, queued: r.queued, confidence: r.confidence,
    hasDate: r.stockoutAt !== null,
  })),
  forecastSummary: summariseForecast(forecast),
  forecastMaxCap: forecastRestock(
    [item({ id: 'cap', qty: 10, minQty: 1, maxQty: 20 })],
    [], [log({ id: 'cap0', stockItemId: 'cap', action: 'in', delta: 100, createdAt: '2026-01-22T00:00:00.000Z' }),
        log({ id: 'cap1', stockItemId: 'cap', delta: -100, createdAt: '2026-01-31T00:00:00.000Z' })],
    { ...fopts, now: '2026-02-01T00:00:00.000Z' })[0],

  change: {
    update: describeChange(changeLogs[0]),
    create: describeChange(changeLogs[1]),
    movement: describeChange(changeLogs[2]),
    remove: describeChange(changeLogs[3]),
    values: {
      action: distinctValues(changeLogs, 'action'),
      source: distinctValues(changeLogs, 'source'),
      field: distinctValues(changeLogs, 'field'),
    },
    filtered: {
      all: filterChangeLogs(changeLogs, EMPTY_CHANGE_FILTERS).map((l) => l.id),
      bySearch: filterChangeLogs(changeLogs, { ...EMPTY_CHANGE_FILTERS, search: 'supplier' }).map((l) => l.id),
      byOperator: filterChangeLogs(changeLogs, { ...EMPTY_CHANGE_FILTERS, search: 'ravi' }).map((l) => l.id),
      byAction: filterChangeLogs(changeLogs, { ...EMPTY_CHANGE_FILTERS, action: 'out' }).map((l) => l.id),
      bySource: filterChangeLogs(changeLogs, { ...EMPTY_CHANGE_FILTERS, source: 'whatsapp_auto_reply' }).map((l) => l.id),
      noMatch: filterChangeLogs(changeLogs, { ...EMPTY_CHANGE_FILTERS, search: 'zzz' }).length,
    },
    stats: changeLogStats(changeLogs, statsNow),
    csv: changeLogCsv(changeLogs),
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

console.log('\n=== forecast: measured from real outflow, with its denominator ===');
ok('no history means no rate, not a guessed one', d.forecast.none.perDay === 0 && d.forecast.none.confidence === 'none');
ok('units out sums the negative movements', d.forecast.a.unitsOut === 30, String(d.forecast.a.unitsOut));
ok('receiving stock does not reduce the rate', d.forecast.a.movements === 2, String(d.forecast.a.movements));
ok('a deletion is not trade and is excluded', d.forecast.a.unitsOut !== 530, String(d.forecast.a.unitsOut));
ok('the rate divides by the observed span (30 / 12d)', Math.abs(d.forecast.a.perDay - 2.5) < 1e-9, String(d.forecast.a.perDay));
ok('an out-of-window movement is ignored', d.forecast.outsideWindowIgnored.unitsOut === 10 && d.forecast.outsideWindowIgnored.movements === 1, JSON.stringify(d.forecast.outsideWindowIgnored));
ok('the span never goes below one day', d.forecast.floorOneDay.observedDays === 1, String(d.forecast.floorOneDay.observedDays));
ok('three movements over three weeks is medium confidence', d.forecast.medium.confidence === 'medium', d.forecast.medium.confidence);
ok('many movements over a month is high confidence', d.forecast.high.confidence === 'high', d.forecast.high.confidence);
ok('days of cover = qty / rate', d.forecast.cover.normal === 20, String(d.forecast.cover.normal));
ok('no rate means cover is unknown, not infinite', d.forecast.cover.noRate === null);
ok('negative stock clamps to zero days', d.forecast.cover.negativeQty === 0);
ok('no rate is labelled unknown', d.forecast.coverLabel.unknown === 'cover unknown', d.forecast.coverLabel.unknown);
ok('zero cover is labelled out now', d.forecast.coverLabel.out === 'out now', d.forecast.coverLabel.out);
ok('a fraction of a day is not rounded to zero', d.forecast.coverLabel.underOne === 'less than a day', d.forecast.coverLabel.underOne);
ok('one day is singular', d.forecast.coverLabel.one === '1 day', d.forecast.coverLabel.one);
ok('several days are plural and rounded', d.forecast.coverLabel.many === '4 days', d.forecast.coverLabel.many);

console.log('\n=== forecast: ranked by urgency, not by name ===');
ok('only items with movement are forecast', !d.forecastRows.some((r) => r.id === 'd'), JSON.stringify(d.forecastRows.map((r) => r.id)));
ok('inactive items are never forecast', !d.forecastRows.some((r) => r.id === 'e'));
ok('healthy items are left out', !d.forecastRows.some((r) => r.id === 'f'));
ok('out of stock ranks first', d.forecastRows[0]?.id === 'c', JSON.stringify(d.forecastRows));
ok('then the soonest run-out', d.forecastRows[1]?.id === 'a' && d.forecastRows[1]?.urgency === 'critical', JSON.stringify(d.forecastRows[1]));
ok('then the watch item', d.forecastRows[2]?.id === 'b' && d.forecastRows[2]?.urgency === 'watch', JSON.stringify(d.forecastRows[2]));
ok('days of cover is carried through', d.forecastRows[1]?.days === 4, String(d.forecastRows[1]?.days));
ok('a queued item is marked, not hidden', d.forecastRows.find((r) => r.id === 'a')?.queued === true);
ok('a projected date exists when a rate exists', d.forecastRows.every((r) => r.hasDate));
ok('suggested qty covers lead + review time', d.forecastRows.find((r) => r.id === 'a')?.suggested === 43, String(d.forecastRows.find((r) => r.id === 'a')?.suggested));
ok('the shelf maximum caps the suggestion', d.forecastMaxCap.suggestedQty === 10, String(d.forecastMaxCap.suggestedQty));
ok('summary counts each urgency', d.forecastSummary.out === 1 && d.forecastSummary.critical === 1 && d.forecastSummary.watch === 1, JSON.stringify(d.forecastSummary));
ok('summary names the next stockout', d.forecastSummary.nextStockoutAt !== null);

console.log('\n=== change history: readable, filterable, exportable ===');
ok('an edit names each changed field', d.change.update.summary === 'Qty 120 → 118 · Cost ₹850 → ₹900', d.change.update.summary);
ok('an unchanged field is not mentioned', !d.change.update.summary.includes('Name'));
ok('the before value is the first change', d.change.update.before === 'Qty 120', d.change.update.before);
ok('the after value is the first change', d.change.update.after === 'Qty 118', d.change.update.after);
ok('a creation says what was created', d.change.create.summary === 'Item created · 5 pcs', d.change.create.summary);
ok('a quantity movement reads as one', d.change.movement.summary === 'Stock out 10 → 7 (-3)', d.change.movement.summary);
ok('a deletion says what was lost', d.change.remove.summary === 'Item deleted · had 2 set', d.change.remove.summary);
ok('filter values are distinct and sorted', d.change.values.source.join(',') === 'manual,whatsapp_auto_reply', d.change.values.source.join(','));
ok('no filter keeps everything', d.change.filtered.all.length === 4);
ok('search matches the reason', d.change.filtered.bySearch.join(',') === 'c1', d.change.filtered.bySearch.join(','));
ok('search matches the operator case-insensitively', d.change.filtered.byOperator.join(',') === 'c2,c4', d.change.filtered.byOperator.join(','));
ok('action filter is exact', d.change.filtered.byAction.join(',') === 'c3');
ok('source filter is exact', d.change.filtered.bySource.join(',') === 'c3');
ok('a miss returns nothing rather than everything', d.change.filtered.noMatch === 0);
ok('stats count today, items and operators', d.change.stats.total === 4 && d.change.stats.today === 2 && d.change.stats.items === 3 && d.change.stats.operators === 2, JSON.stringify(d.change.stats));
ok('the CSV names the readable summary', d.change.csv.split('\n')[0].includes('summary'));
ok('the CSV carries the rendered change', d.change.csv.includes('Qty 120 → 118'));


console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
