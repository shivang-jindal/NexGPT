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
  const events = c.deliveryEvents({
    entry: [{ changes: [{ field: 'messages', value: { messages: [
      { type: 'status', statuses: [
        { id: 'wamid.1', status: 'delivered', timestamp: '123', recipient_id: '919876543210' },
        { id: 'wamid.2', status: 'read', timestamp: '124', recipient_id: '919876543210' },
      ] },
    ] } }] }],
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

console.log('\n=== rate limit is server-side, not caller-controlled ===');
{
  ok('minimum interval defined as 1000ms', wa.MIN_SEND_INTERVAL_MS === 1000);
  ok('idempotency TTL is finite', wa.IDEMPOTENCY_TTL_MS > 0);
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
