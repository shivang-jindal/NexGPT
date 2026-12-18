/**
 * Tests for the customer follow-up queue.
 *
 * The queue decides who gets answered next, so the assertions check both
 * directions: a customer who is waiting appears, one who was already answered
 * does not, and a contact who must not be messaged is still visible but marked
 * unreachable. Drafts are checked for what they fill and, just as important,
 * for what they refuse to invent.
 *
 * Run: node scripts/test-followup.mjs
 */
import { build } from 'esbuild';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';

const root = process.cwd();
const outDir = mkdtempSync(path.join(root, 'node_modules', '.futest-'));

const harness = `
import {
  buildFollowUpQueue, summariseFollowUps, draftReply, pickTemplate,
  findContact, formatWaiting,
} from '@/modules/whatsapp/followUp';

const NOW = '2026-02-01T12:00:00.000Z';
const msg = (over = {}) => ({
  id: 'm1', direction: 'inbound', phone: '+919876543210', name: 'Priya', body: 'Hello',
  status: 'received', createdAt: '2026-01-01T10:00:00.000Z', ...over,
});
const contact = (over = {}) => ({
  id: 'ct1', name: 'Priya Sharma', phone: '+919876543210', tags: ['retail'],
  blocked: false, optedIn: false, createdAt: '', updatedAt: '', ...over,
});
const template = (over = {}) => ({
  id: 't1', name: 'Price follow-up', content: 'Hi {{name}}, the rate for {{item}} is ₹{{price}}.',
  variables: ['name', 'item', 'price'], category: 'followup', active: true,
  createdAt: '', updatedAt: '2026-01-01', ...over,
});

const messages = [
  msg({ id: 'p1', body: 'Do you have cotton sarees?', createdAt: '2026-01-31T06:00:00.000Z' }),
  msg({ id: 'r1', phone: '+919812345678', name: 'Ravi', body: 'Any lehenga?', createdAt: '2026-01-30T10:00:00.000Z' }),
  msg({ id: 'r2', phone: '+919812345678', name: 'Ravi', direction: 'outbound', status: 'sent', body: 'Yes', createdAt: '2026-01-30T11:00:00.000Z' }),
  msg({ id: 'n1', phone: '+919900112233', name: 'Neha', body: 'Also 50 pieces', createdAt: '2026-02-01T05:00:00.000Z' }),
  msg({ id: 'n2', phone: '+919900112233', name: 'Neha', body: 'Price for bed set?', createdAt: '2026-02-01T07:00:00.000Z' }),
  msg({ id: 'g1', phone: '12345@g.us', body: 'group message', createdAt: '2026-01-31T00:00:00.000Z' }),
  msg({ id: 'b1', phone: '+919111111111', name: 'Blocked Buyer', body: 'Hello?', createdAt: '2026-01-20T00:00:00.000Z' }),
];
const contacts = [
  contact(),
  contact({ id: 'ct2', phone: '+919900112233', name: 'Neha Gupta', optedIn: true }),
  contact({ id: 'ct3', phone: '+919111111111', name: 'Blocked Buyer', blocked: true }),
];
const templates = [
  template(),
  template({ id: 't2', name: 'Out of stock reply', category: 'auto_reply', content: 'Hi {{name}}, {{item}} is out of stock.', updatedAt: '2026-01-05' }),
  template({ id: 't3', name: 'Inactive', active: false }),
];

const slim = (e) => ({
  phone: e.phone, name: e.name, waiting: Math.round(e.waitingHours * 10) / 10,
  overdue: Math.round(e.overdueHours * 10) / 10, isOverdue: e.isOverdue,
  count: e.inboundCount, canReply: e.canReply, blocked: e.blocked, optedOut: e.optedOut,
  draft: e.draft, templateId: e.templateId ?? null, unfilled: e.unfilled,
});

const queue = buildFollowUpQueue({ messages, contacts, templates }, { now: NOW, targetHours: 24 });
const out = {
  order: queue.map((e) => e.name),
  byName: Object.fromEntries(queue.map((e) => [e.name, slim(e)])),
  summary: summariseFollowUps(queue),
  strictTarget: buildFollowUpQueue({ messages, contacts, templates }, { now: NOW, targetHours: 72 })
    .map((e) => ({ name: e.name, overdue: e.isOverdue })),
  optedOut: buildFollowUpQueue(
    { messages: [msg({ id: 'o1', phone: '+919222222222' })], contacts: [contact({ id: 'ct4', phone: '+919222222222', optedOutAt: NOW })] },
    { now: NOW },
  )[0],
  noTemplates: draftReply('Where is my order?', 'Asha Verma', []),
  noName: draftReply('Where is my order?', '+915555555555', []),
  templateInactive: pickTemplate([template({ active: false })], 'price') ?? null,
  templateIntent: pickTemplate(templates, 'What is the price?')?.id ?? null,
  templateStock: pickTemplate(templates, 'Is this in stock?')?.id ?? null,
  contactExact: findContact(contacts, '+91 99001 12233')?.id ?? null,
  contactSuffix: findContact([contact()], '9876543210')?.id ?? null,
  contactShort: findContact([contact()], '54321') ?? null,
  waiting: {
    minutes: formatWaiting(0.5),
    hours: formatWaiting(5),
    mixed: formatWaiting(28),
    days: formatWaiting(48),
    none: formatWaiting(0),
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

console.log('\n=== only genuinely unanswered customers are queued ===');
ok('the waiting customer is queued', d.order.includes('Priya Sharma'), d.order.join(','));
ok('the already-replied customer is not', !d.order.includes('Ravi'), d.order.join(','));
ok('a group chat is not a customer', !d.order.some((n) => n.includes('group')), d.order.join(','));
ok('an unreachable contact is still visible', d.order.includes('Blocked Buyer'), d.order.join(','));

console.log('\n=== ranking: answerable first, then the longest wait ===');
ok('the overdue customer ranks first', d.order[0] === 'Priya Sharma', d.order.join(','));
ok('the shorter wait ranks second', d.order[1] === 'Neha Gupta', d.order.join(','));
ok('the blocked contact ranks last despite being oldest', d.order[2] === 'Blocked Buyer', d.order.join(','));

console.log('\n=== waiting time is measured, not estimated ===');
ok('Priya waited 30h', d.byName['Priya Sharma'].waiting === 30, String(d.byName['Priya Sharma'].waiting));
ok('30h against a 24h target is 6h overdue', d.byName['Priya Sharma'].overdue === 6, String(d.byName['Priya Sharma'].overdue));
ok('and is flagged overdue', d.byName['Priya Sharma'].isOverdue === true);
ok('Neha waited 5h', d.byName['Neha Gupta'].waiting === 5, String(d.byName['Neha Gupta'].waiting));
ok('5h is not overdue', d.byName['Neha Gupta'].isOverdue === false);
ok('a longer target clears the overdue flag for reachable customers', d.strictTarget.filter((x) => x.name !== 'Blocked Buyer').every((x) => x.overdue === false), JSON.stringify(d.strictTarget));
ok('consecutive messages count as one conversation', d.byName['Neha Gupta'].count === 2, String(d.byName['Neha Gupta'].count));

console.log('\n=== drafts fill what is known and flag what is not ===');
ok('a stock question picks the stock template', d.byName['Priya Sharma'].templateId === 't2', String(d.byName['Priya Sharma'].templateId));
ok('the name is substituted', d.byName['Priya Sharma'].draft.startsWith('Hi Priya,'), d.byName['Priya Sharma'].draft);
ok('the unknown item is left visible, not invented', d.byName['Priya Sharma'].draft.includes('{{item}}'), d.byName['Priya Sharma'].draft);
ok('the unknown placeholder is reported', d.byName['Priya Sharma'].unfilled.join(',') === 'item', d.byName['Priya Sharma'].unfilled.join(','));
ok('a price question picks the follow-up template', d.byName['Neha Gupta'].templateId === 't1', String(d.byName['Neha Gupta'].templateId));
ok('two unknown placeholders are reported', d.byName['Neha Gupta'].unfilled.join(',') === 'item,price', d.byName['Neha Gupta'].unfilled.join(','));
ok('no template still produces a usable draft', d.noTemplates.text.startsWith('Hi Asha, thanks for your message.'), d.noTemplates.text);
ok('a number with no saved name is not greeted as a name', d.noName.text.startsWith('Hello,'), d.noName.text);
ok('an inactive template is never picked', d.templateInactive === null);
ok('intent selects the matching template', d.templateIntent === 't1', String(d.templateIntent));
ok('a different intent selects a different one', d.templateStock === 't2', String(d.templateStock));

console.log('\n=== consent is respected, not bypassed ===');
ok('a blocked contact cannot be replied to', d.byName['Blocked Buyer'].canReply === false && d.byName['Blocked Buyer'].blocked === true);
ok('an opted-out contact cannot be replied to', d.optedOut.canReply === false && d.optedOut.optedOut === true);
ok('an ordinary waiting customer can be replied to', d.byName['Priya Sharma'].canReply === true);

console.log('\n=== contact lookup tolerates real number formats ===');
ok('spaces and a plus sign still match', d.contactExact === 'ct2', String(d.contactExact));
ok('a number without the country code matches', d.contactSuffix === 'ct1');
ok('a too-short fragment matches nobody', d.contactShort === null);

console.log('\n=== summary and labels ===');
ok('three conversations are waiting', d.summary.total === 3, String(d.summary.total));
ok('two are overdue', d.summary.overdue === 2, String(d.summary.overdue));
ok('two can be reached', d.summary.reachable === 2, String(d.summary.reachable));
ok('two drafts need details', d.summary.needsDetails === 2, String(d.summary.needsDetails));
ok('the oldest wait is reported', d.summary.oldestHours === 300, String(d.summary.oldestHours));
ok('minutes are shown for a short wait', d.waiting.minutes === '30m', d.waiting.minutes);
ok('hours for a medium one', d.waiting.hours === '5h', d.waiting.hours);
ok('days and hours for a long one', d.waiting.mixed === '1d 4h', d.waiting.mixed);
ok('whole days drop the hours', d.waiting.days === '2d', d.waiting.days);
ok('zero waits read as now', d.waiting.none === 'now');

console.log('\n=== this test can fail ===');
ok('a queue that returned every number would be caught', d.summary.total === 3);
ok('a draft that invented a price would be caught', !/₹\d/.test(d.byName['Neha Gupta'].draft), d.byName['Neha Gupta'].draft);
ok('a consent gate that always allowed would be caught', d.byName['Blocked Buyer'].canReply === false);

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
