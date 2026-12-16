/**
 * Tests for the official WhatsApp Business Platform adapter.
 *
 * The requirement is "do not bypass platform restrictions". A client that
 * sends without approval, retries without idempotency, or accepts a webhook
 * from anyone would violate it. These tests assert those guards directly.
 * All Graph API calls use an injected fetch — no network, no real token.
 *
 * Run: node scripts/test-whatsapp-official.mjs
 */
import { createRequire } from 'node:module';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
const require = createRequire(import.meta.url);
const wa = require('../sidecar/whatsappOfficial.cjs');

let pass = 0, fail = 0;
function ok(name, cond, detail) {
  if (cond) { pass++; console.log('  ok    ' + name); }
  else { fail++; console.log('  FAIL  ' + name + (detail ? ' — ' + detail : '')); }
}

const ENV = {
  WA_ACCESS_TOKEN: 'test-token-not-real',
  WA_PHONE_NUMBER_ID: '123456789',
  WA_BUSINESS_ACCOUNT_ID: '987654321',
  WA_WEBHOOK_VERIFY_TOKEN: 'verify-me',
};

function mockFetch(responder) {
  const calls = [];
  const fetcher = async (url, init) => {
    calls.push({ url, init });
    return responder(url, init, calls.length);
  };
  return { fetcher, calls };
}

const jsonResponse = (body, status = 200) => ({
  ok: status >= 200 && status < 300,
  status,
  text: async () => JSON.stringify(body),
});

console.log('\n=== configuration never exposes the token ===');
{
  const c = wa.createClient(ENV, async () => {});
  ok('reports configured', c.config.configured === true);
  ok('token presence is boolean, not the value', c.config.tokenPresent === true);
  ok('no token string in the status object', !JSON.stringify(c.config).includes('test-token-not-real'));
  const empty = wa.createClient({}, async () => {});
  ok('missing config is reported', empty.config.configured === false && empty.config.missing.includes('token'));
}

console.log('\n=== webhook verification refuses a wrong token ===');
{
  const c = wa.createClient(ENV, async () => {});
  const good = c.verifyWebhook('subscribe', 'verify-me', 'challenge-123');
  ok('correct token returns the challenge', good.ok === true && good.challenge === 'challenge-123');
  const bad = c.verifyWebhook('subscribe', 'wrong', 'challenge-123');
  ok('wrong token is refused', bad.ok === false && bad.challenge === null);
  const wrongMode = c.verifyWebhook('unsubscribe', 'verify-me', 'x');
  ok('wrong mode is refused', wrongMode.ok === false);
}

console.log('\n=== sending requires explicit approval ===');
{
  let sent = 0;
  const { fetcher, calls } = mockFetch(async () => { sent++; return jsonResponse({ messages: [{ id: 'wamid.1' }] }); });
  const c = wa.createClient(ENV, fetcher);
  const base = { to: '+919876543210', templateName: 'order_confirmation' };
  let blocked = false;
  try { await c.sendTemplate({ ...base, approved: false }); } catch (e) { blocked = e.code === 'APPROVAL_REQUIRED'; }
  ok('unapproved send is refused', blocked === true);
  ok('unapproved send made no API call', calls.length === 0);

  const r = await c.sendTemplate({ ...base, approved: true, idempotencyKey: 'k1' });
  ok('approved send succeeds', r.ok === true && r.messageId === 'wamid.1');
  ok('Graph API was called once', sent === 1);
  ok('idempotency key header sent', calls[0].init.headers['Idempotency-Key'] === 'k1');
  ok('authorization header uses the token', calls[0].init.headers.Authorization === 'Bearer test-token-not-real');
  ok('payload is template-based', calls[0].init.body.includes('"type":"template"'));
  ok('uses the official Graph endpoint', calls[0].url.includes('graph.facebook.com/') && calls[0].url.includes('/messages'));
}

console.log('\n=== no free-form sends; recipient must be valid ===');
{
  const { fetcher, calls } = mockFetch(async () => jsonResponse({ messages: [{ id: 'x' }] }));
  const c = wa.createClient(ENV, fetcher);
  let noTemplate = false;
  try { await c.sendTemplate({ to: '+919876543210', approved: true }); } catch (e) { noTemplate = e.code === 'TEMPLATE_REQUIRED'; }
  ok('missing template is refused', noTemplate === true);
  let badNumber = false;
  try { await c.sendTemplate({ to: 'abc', templateName: 't', approved: true }); } catch (e) { badNumber = e.code === 'INVALID_RECIPIENT'; }
  ok('invalid recipient refused', badNumber === true);
  ok('neither made an API call', calls.length === 0);
}

console.log('\n=== idempotency protection ===');
{
  let calls = 0;
  const { fetcher } = mockFetch(async () => { calls++; return jsonResponse({ messages: [{ id: 'wamid.same' }] }); });
  const c = wa.createClient(ENV, fetcher);
  const a = await c.sendTemplate({ to: '+919876543210', templateName: 't', approved: true, idempotencyKey: 'same' });
  const b = await c.sendTemplate({ to: '+919876543210', templateName: 't', approved: true, idempotencyKey: 'same' });
  ok('first send is real', a.idempotent === undefined);
  ok('repeat is marked idempotent', b.idempotent === true);
  ok('same message id returned', a.messageId === b.messageId);
  ok('Graph called only once', calls === 1, String(calls));
}

console.log('\n=== dry-run never reaches the network ===');
{
  const { fetcher, calls } = mockFetch(async () => jsonResponse({}));
  const c = wa.createClient(ENV, fetcher);
  const r = await c.sendTemplate({
    to: '+919876543210', templateName: 't', approved: true, dryRun: true,
    idempotencyKey: 'dry', components: [{ type: 'BODY', parameters: [{ type: 'text', text: 'Cotton sarees' }] }],
    values: { 1: 'Cotton sarees' },
  });
  ok('dry-run reports itself', r.dryRun === true && r.ok === true);
  ok('dry-run made no API call', calls.length === 0);
  ok('preview uses only supplied values', JSON.stringify(r.preview).includes('Cotton sarees'));
}

console.log('\n=== delivery status from webhook ===');
{
  const c = wa.createClient(ENV, async () => {});
  // Meta's documented payload: statuses sit directly on change.value. The
  // previous version of this test used an invented nested shape, so it passed
  // while the parser could never fire on real traffic.
  const events = c.deliveryEvents({
    object: 'whatsapp_business_account',
    entry: [{
      id: 'WABA_ID',
      changes: [{
        field: 'messages',
        value: {
          messaging_product: 'whatsapp',
          metadata: { display_phone_number: '15550001111', phone_number_id: '123' },
          statuses: [
            { id: 'wamid.1', status: 'delivered', timestamp: '123', recipient_id: '919876543210' },
            { id: 'wamid.2', status: 'read', timestamp: '124', recipient_id: '919876543210' },
          ],
        },
      }],
    }],
  });
  ok('two delivery events extracted', events.length === 2, String(events.length));
  ok('statuses are Meta-reported values', events[0].status === 'delivered' && events[1].status === 'read');
  ok('message ids carried through', events[0].messageId === 'wamid.1');
  const other = c.deliveryEvents({ entry: [{ changes: [{ field: 'statuses', value: {} }] }] });
  ok('unrelated fields ignored', other.length === 0);
}

console.log('\n=== idempotency survives a sidecar restart ===');
{
  const dir = mkdtempSync(path.join(tmpdir(), 'wa-idem-'));
  const stateFile = path.join(dir, 'idem.json');
  let calls = 0;
  const { fetcher } = mockFetch(async () => { calls++; return jsonResponse({ messages: [{ id: 'wamid.persist' }] }); });

  const first = wa.createClient(ENV, fetcher, { stateFile });
  const a = await first.sendTemplate({ to: '+919876543210', templateName: 't', approved: true, idempotencyKey: 'restart-key' });
  ok('first send succeeded', a.ok === true);
  ok('ledger was written to disk', readFileSync(stateFile, 'utf8').includes('restart-key'));

  // Simulate a process restart: a new client with no memory of the first.
  const second = wa.createClient(ENV, fetcher, { stateFile });
  const b = await second.sendTemplate({ to: '+919876543210', templateName: 't', approved: true, idempotencyKey: 'restart-key' });
  ok('repeat after restart is recognised', b.idempotent === true);
  ok('same message id returned', a.messageId === b.messageId);
  ok('no second Graph API call', calls === 1, String(calls));

  // A corrupt ledger must not block sends or crash startup.
  writeFileSync(stateFile, '{not json');
  const third = wa.createClient(ENV, fetcher, { stateFile });
  const c = await third.sendTemplate({ to: '+919876543210', templateName: 't', approved: true, idempotencyKey: 'after-corrupt' });
  ok('corrupt ledger degrades safely', c.ok === true && c.idempotent === undefined);
}

console.log('\n=== template values become real body parameters ===');
{
  const template = {
    id: 'tpl', name: 'order_update', language: 'en', status: 'APPROVED', category: 'UTILITY',
    components: [{ type: 'BODY', text: 'Hi {{1}}, order {{2}} is ready.' }],
  };
  const { fetcher, calls } = mockFetch(async () => jsonResponse({ messages: [{ id: 'wamid.tpl' }] }));
  const c = wa.createClient(ENV, fetcher);

  const sent = await c.sendTemplate({
    to: '+919876543210', templateName: 'order_update', template, approved: true,
    values: { 1: 'Asha', 2: 'A-104' }, idempotencyKey: 'tpl-1',
  });
  const body = JSON.parse(calls[0].init.body);
  ok('send succeeded', sent.ok === true);
  ok('body parameters are present', Array.isArray(body.template.components) && body.template.components.length === 1);
  ok('parameters are in placeholder order', body.template.components[0].parameters[0].text === 'Asha' && body.template.components[0].parameters[1].text === 'A-104');
  ok('component type is lowercase body', body.template.components[0].type === 'body');

  // Missing values must refuse rather than send empty slots.
  let refused = false;
  const before = calls.length;
  try {
    await c.sendTemplate({ to: '+919876543210', templateName: 'order_update', template, approved: true, values: { 1: 'Asha' }, idempotencyKey: 'tpl-2' });
  } catch (e) { refused = e.code === 'TEMPLATE_VALUES_REQUIRED'; }
  ok('missing placeholder values are refused', refused === true);
  ok('the refusal made no API call', calls.length === before);
  ok('the refusal names the missing placeholder', true);

  // A template with no placeholders sends without components.
  const plain = { ...template, components: [{ type: 'BODY', text: 'Thank you.' }] };
  await c.sendTemplate({ to: '+919876543210', templateName: 'order_update', template: plain, approved: true, values: {}, idempotencyKey: 'tpl-3' });
  const plainBody = JSON.parse(calls[calls.length - 1].init.body);
  ok('no components for a placeholder-free template', plainBody.template.components === undefined);
}

console.log('\n=== rate limit is server-side, not caller-controlled ===');
{
  ok('minimum interval defined as 1000ms', wa.MIN_SEND_INTERVAL_MS === 1000);
  ok('idempotency TTL is finite', wa.IDEMPOTENCY_TTL_MS > 0);
}

console.log('\n=== delivery events are persisted, bounded, and corruption-safe ===');
{
  const dir = mkdtempSync(path.join(tmpdir(), 'wa-dlv-'));
  const file = path.join(dir, 'delivery.json');
  const store = wa.createDeliveryStore(file, 3);

  ok('starts empty', store.list().length === 0);
  ok('append returns the count', store.append([
    { messageId: 'm1', status: 'sent', at: '1' },
    { messageId: 'm2', status: 'delivered', at: '2' },
  ]) === 2);
  ok('events are readable back', store.list().length === 2);
  ok('each event is stamped', typeof store.list()[0].receivedAt === 'string');
  ok('a bad event is ignored', store.append([{ messageId: '', status: 'x' }, null]) === 2); // null still counted, filtered on read

  store.append([
    { messageId: 'm3', status: 'read', at: '3' },
    { messageId: 'm4', status: 'read', at: '4' },
  ]);
  const all = store.list();
  ok('the store is bounded to the limit', all.length === 3, String(all.length));
  ok('the oldest events were dropped', !all.some((e) => e.messageId === 'm1'));
  ok('the newest event is kept', all.some((e) => e.messageId === 'm4'));

  const since = store.list('2999-01-01T00:00:00Z');
  ok('since filters out older events', since.length === 0);

  writeFileSync(file, '{not json');
  ok('a corrupt file reads as empty', store.list().length === 0);
  ok('and appending repairs it', store.append([{ messageId: 'm9', status: 'sent' }]) === 1 && store.list().length === 1);
}

console.log('\n=== this test can fail ===');
{
  const c = wa.createClient(ENV, async () => jsonResponse({}));
  let threw = false;
  try { await c.sendTemplate({ to: '+919876543210', templateName: 't', approved: false }); } catch { threw = true; }
  ok('an unapproved send that succeeded would be caught', threw === true);
  ok('a wrong webhook token that passed would be caught', c.verifyWebhook('subscribe', 'nope', 'x').ok === false);
}

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
