'use strict';

/**
 * Tests for the auto-reply rule engine.
 *
 * Run: node scripts/test-auto-reply.mjs
 *
 * Pure logic, no browser and no network, so this is fast and runs in the `rules` CI
 * job alongside the Firestore checks.
 */
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const A = require('../sidecar/autoReply.cjs');

let pass = 0;
let fail = 0;
const failures = [];

function check(name, fn) {
  try {
    fn();
    pass++;
    console.log(`  ok    ${name}`);
  } catch (err) {
    fail++;
    failures.push(`${name}: ${err.message}`);
    console.log(`  FAIL  ${name}\n          ${err.message}`);
  }
}
function eq(actual, expected, msg) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) throw new Error(`${msg || ''} expected ${e}, got ${a}`);
}
function truthy(v, msg) {
  if (!v) throw new Error(msg || 'expected truthy, got ' + JSON.stringify(v));
}

const RULES = [
  { id: 'price', matchText: 'rate', reply: 'Our rates: {name}' },
  { id: 'hours', matchText: 'open', reply: 'We are open 9-6.' },
];

console.log('\n=== keyword matching ===');

check('a keyword replies', () => {
  const r = A.decide({ from: '919812345678@c.us', body: 'what is the rate?', rules: RULES });
  eq(r.reply, 'Our rates: {name}', 'reply');
  eq(r.rule.id, 'price', 'rule id');
});

check('matching ignores case and extra spaces', () => {
  const r = A.decide({ from: '919812345678@c.us', body: '  WHAT   is the   RATE  ', rules: RULES });
  truthy(r.reply, 'should have replied');
});

check('substring match catches rate/rates/rate list', () => {
  for (const body of ['rate', 'rates', 'rate list please', 'what rate?']) {
    truthy(A.decide({ from: '919@c.us', body, rules: RULES }).reply, 'no reply for: ' + body);
  }
});

check('first matching rule wins, not the best one', () => {
  const r = A.decide({
    from: '919@c.us',
    body: 'what is the rate and are you open?',
    rules: RULES,
  });
  eq(r.rule.id, 'price', 'expected the first rule in the list');
});

check('no match means silence', () => {
  const r = A.decide({ from: '919@c.us', body: 'hello there', rules: RULES });
  eq(r.reply, null, 'reply');
  eq(r.reason, 'no-match', 'reason');
});

console.log('\n=== number matching ===');

check('a number rule matches across WhatsApp address formats', () => {
  const rules = [{ id: 'vip', matchPhone: '+91 98123-45678', reply: 'VIP line' }];
  for (const from of ['919812345678@c.us', '919812345678', '+91 98123 45678', '91-98123-45678@g.us']) {
    truthy(A.decide({ from, body: 'anything', rules }).reply, 'no reply for ' + from);
  }
});

check('a number rule does not match a different number', () => {
  const rules = [{ id: 'vip', matchPhone: '919812345678', reply: 'VIP line' }];
  eq(A.decide({ from: '919999999999@c.us', body: 'hi', rules }).reply, null, 'should not match');
});

console.log('\n=== media messages ===');

check('a photo gets no reply by default', () => {
  const r = A.decide({ from: '919@c.us', body: 'rate', type: 'image', rules: RULES });
  eq(r.reply, null, 'should stay silent on media');
});

check('a keyword reply CAN opt into media', () => {
  const rules = [{ id: 'm', matchText: 'rate', matchMedia: true, reply: 'Sending rates now' }];
  const r = A.decide({ from: '919@c.us', body: 'rate', type: 'image', rules });
  eq(r.reply, 'Sending rates now', 'reply');
});

check('a catch-all still does not answer media', () => {
  const rules = [{ id: 'c', catchAll: true, reply: 'Hello' }];
  eq(A.decide({ from: '919@c.us', body: '', type: 'video', rules }).reply, null, 'media');
  truthy(A.decide({ from: '919@c.us', body: 'hi', type: 'chat', rules }).reply, 'text');
});

console.log('\n=== the loop guard ===');

check('our own messages are never answered', () => {
  const r = A.decide({ from: '919@c.us', body: 'rate', fromMe: true, rules: RULES });
  eq(r.reply, null, 'reply');
  eq(r.reason, 'outbound-message', 'reason');
});

check('a catch-all cannot answer itself into a loop', () => {
  const rules = [{ id: 'c', catchAll: true, reply: 'Thanks for messaging' }];
  eq(A.decide({ from: '919@c.us', body: 'hi', fromMe: true, rules }).reply, null, 'no loop');
});

console.log('\n=== the master switch ===');

check('disabled globally means silence even on a match', () => {
  const r = A.decide({ from: '919@c.us', body: 'rate', rules: RULES }, { enabled: false });
  eq(r.reply, null, 'reply');
  eq(r.reason, 'disabled-globally', 'reason');
});

check('a disabled rule is skipped', () => {
  const rules = [{ id: 'a', matchText: 'rate', reply: 'A', enabled: false }, { id: 'b', matchText: 'rate', reply: 'B' }];
  eq(A.decide({ from: '919@c.us', body: 'rate', rules }).rule.id, 'b', 'should skip the disabled one');
});

console.log('\n=== cooldown ===');

check('a second message inside the cooldown is not answered twice', () => {
  const now = 1_700_000_000_000;
  const rules = [{ id: 'r', matchText: 'rate', reply: 'Here', cooldownMs: 60_000 }];
  const recent = { '919812345678': now - 1_000 };

  const r = A.decide({ from: '919812345678@c.us', body: 'rate', rules, now }, { recent });
  eq(r.reply, null, 'reply');
  eq(r.reason, 'cooldown', 'reason');
});

check('the same message is answered again once the cooldown expires', () => {
  const now = 1_700_000_000_000;
  const rules = [{ id: 'r', matchText: 'rate', reply: 'Here', cooldownMs: 60_000 }];
  const recent = { '919812345678': now - 61_000 };

  truthy(A.decide({ from: '919812345678@c.us', body: 'rate', rules, now }, { recent }).reply, 'should reply');
});

console.log('\n=== catch-all safety ===');

check('an empty rule cannot become a blanket responder', () => {
  // No keyword, no number, and catchAll not set: must not match everything.
  const rules = [{ id: 'x', reply: 'Hello' }];
  eq(A.decide({ from: '919@c.us', body: 'anything at all', rules }).reply, null, 'should not match');
});

check('an explicit catch-all does match everything', () => {
  const rules = [{ id: 'x', catchAll: true, reply: 'Hello' }];
  const r = A.decide({ from: '919@c.us', body: 'anything at all', rules });
  eq(r.reply, 'Hello', 'reply');
  eq(r.reason, 'catch-all', 'reason');
});

console.log('\n=== unusable rules are dropped, not silently kept ===');

check('a rule with no reply text is discarded', () => {
  eq(A.sanitiseRules([{ matchText: 'rate', reply: '   ' }]).length, 0, 'dropped');
  eq(A.sanitiseRules([{ matchText: 'rate' }]).length, 0, 'dropped');
});

check('a rule with no reply never replies', () => {
  const r = A.decide({ from: '919@c.us', body: 'rate', rules: [{ matchText: 'rate' }] });
  eq(r.reply, null, 'reply');
});

check('garbage input is tolerated', () => {
  eq(A.sanitiseRules(null).length, 0, 'null');
  eq(A.sanitiseRules(undefined).length, 0, 'undefined');
  eq(A.sanitiseRules('nope').length, 0, 'string');
  eq(A.sanitiseRules([null, 42, 'x', { reply: 'ok' }]).length, 1, 'mixed');
});

check('an empty rule set is silence, not an error', () => {
  const r = A.decide({ from: '919@c.us', body: 'rate', rules: [] });
  eq(r.reply, null, 'reply');
  eq(r.reason, 'no-rules', 'reason');
});

console.log('\n=== placeholders ===');

check('an unknown name is left visible rather than blanked', () => {
  // A customer seeing "{name}" immediately knows the reply is automated. Silently
  // deleting it produces "Our rates: " which reads like a bug.
  const r = A.decide({ from: '919@c.us', body: 'rate', rules: [{ matchText: 'rate', reply: 'Hi {name}, rates attached' }] });
  eq(r.reply, 'Hi {name}, rates attached', 'reply');
});

check('the phone placeholder substitutes', () => {
  const r = A.decide({ from: '919812345678@c.us', body: 'rate', rules: [{ matchText: 'rate', reply: 'Ref {phone}' }] });
  eq(r.reply, 'Ref 919812345678', 'reply');
});

console.log('\n=== blank messages ===');

check('a blank text message does not match a keyword rule', () => {
  eq(A.decide({ from: '919@c.us', body: '', rules: RULES }).reply, null, 'should not match');
});

check('a blank message still reaches a catch-all', () => {
  const rules = [{ id: 'c', catchAll: true, reply: 'How can I help?' }];
  truthy(A.decide({ from: '919@c.us', body: '', rules }).reply, 'should reply');
});

console.log('\n=== rule count is capped ===');

check('an enormous rule set cannot exhaust memory at match time', () => {
  const rules = Array.from({ length: 5000 }, (_, i) => ({ id: `r${i}`, matchText: `kw${i}`, reply: 'x' }));
  eq(A.sanitiseRules(rules).length, A.MAX_RULES, 'capped');
});

console.log('\n' + pass + ' passed, ' + fail + ' failed');
if (fail) {
  console.log('\nfailures:');
  for (const f of failures) console.log('  - ' + f);
}
process.exit(fail ? 1 : 0);