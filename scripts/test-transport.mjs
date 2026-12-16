/**
 * Tests for the WhatsApp transport's consent and delivery semantics.
 *
 * `sendViaDeepLink` used to report `ok: true` whenever it could build a URL,
 * even when the popup was blocked and nothing reached WhatsApp. The campaign
 * runner records `ok` as "sent", so a blocked popup produced a sent message no
 * customer ever got. No test covered the transport at all, which is why it
 * survived; these are the first.
 *
 * Run: node scripts/test-transport.mjs
 */
import { build } from 'esbuild';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';

const root = process.cwd();
const outDir = mkdtempSync(path.join(root, 'node_modules', '.transporttest-'));
const entry = path.join(outDir, 'entry.ts');
const bundle = path.join(outDir, 'bundle.cjs');

writeFileSync(entry, `
import { sendViaDeepLink, buildClickToChatUrl, toWaPath, MIN_THROTTLE_MS } from '@/modules/whatsapp/transport';
import { applyDeliveryEvents } from '@/modules/whatsapp/official';

let opens = 0;
let nextResult: unknown = { closed: false };
globalThis.window = {
  open: () => { opens++; return nextResult; },
} as unknown as Window & typeof globalThis;

const phone = '+919876543210';
const out: Record<string, unknown> = {};

// popup blocked
nextResult = null;
const blocked = sendViaDeepLink(phone, 'hello');
out.blocked = { ok: blocked.ok, hasUrl: !!blocked.openUrl, errorMentionsPopup: /pop-up/i.test(String(blocked.error)) };

// popup allowed
nextResult = { closed: false };
const allowed = sendViaDeepLink(phone, 'hello');
out.allowed = { ok: allowed.ok, error: allowed.error ?? null };

// malformed number
const bad = sendViaDeepLink('abc', 'hello');
out.bad = { ok: bad.ok, hasUrl: !!bad.openUrl };

// no consent: must not even try to open a window
const before = opens;
const noConsent = sendViaDeepLink(phone, 'hello', { optedIn: false });
out.noConsent = { ok: noConsent.ok, notOptedIn: noConsent.notOptedIn, opened: opens - before };

// dry run: must not open a window
const beforeDry = opens;
const dry = sendViaDeepLink(phone, 'hello', { dryRun: true });
out.dry = { ok: dry.ok, dryRun: dry.dryRun, opened: opens - beforeDry };

out.url = buildClickToChatUrl(phone, 'hi there');
out.waPath = toWaPath('+91 98765-43210');
out.minThrottle = MIN_THROTTLE_MS;

// delivery merge
const log = [
  { id: 'a', status: 'sent', messageId: 'wamid.a' },
  { id: 'b', status: 'sent', messageId: 'wamid.b' },
  { id: 'c', status: 'sent' },
];
const merged = applyDeliveryEvents(log, [
  { messageId: 'wamid.a', status: 'delivered', at: '1' },
  { messageId: 'wamid.b', status: 'read', at: '2' },
  { messageId: 'wamid.unknown', status: 'read', at: '3' },
  { messageId: 'c', status: 'failed', at: '4' },
]);
out.merge = {
  a: merged[0].status,
  b: merged[1].status,
  c: merged[2].status,
  len: merged.length,
  originalUntouched: log[0].status === 'sent' && log[1].status === 'sent',
  newArray: merged !== (log as unknown),
};

process.stdout.write(JSON.stringify(out));
`, 'utf8');

await build({
  entryPoints: [entry], bundle: true, platform: 'node', format: 'cjs', target: 'node18',
  outfile: bundle, logLevel: 'error', alias: { '@': path.join(root, 'src') },
  define: { 'process.env.NODE_ENV': JSON.stringify('production') },
});
const run = spawnSync(process.execPath, [bundle], { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
rmSync(outDir, { recursive: true, force: true });
if (run.status !== 0) { console.error(String(run.stderr).slice(0, 1200)); process.exit(1); }
const d = JSON.parse(run.stdout);

let pass = 0, fail = 0;
function ok(name, cond, detail) {
  if (cond) { pass++; console.log('  ok    ' + name); }
  else { fail++; console.log('  FAIL  ' + name + (detail ? ' — ' + detail : '')); }
}

console.log('\n=== a blocked popup is NOT reported as sent ===');
ok('ok is false when the popup was blocked', d.blocked.ok === false);
ok('the URL is still offered for a manual retry', d.blocked.hasUrl === true);
ok('the error explains the popup blocker', d.blocked.errorMentionsPopup === true);

console.log('\n=== a successful open is reported as sent ===');
ok('ok is true when the window opened', d.allowed.ok === true);
ok('no error is attached', d.allowed.error === null);

console.log('\n=== invalid input ===');
ok('a malformed number is refused', d.bad.ok === false && d.bad.hasUrl === false);
ok('digits are normalised for wa.me', d.waPath === '919876543210');
ok('the click-to-chat URL is well formed', String(d.url).startsWith('https://wa.me/919876543210?text='));

console.log('\n=== consent and dry-run are enforced before any window opens ===');
ok('no consent means no send', d.noConsent.ok === false && d.noConsent.notOptedIn === true);
ok('and no window was opened', d.noConsent.opened === 0, String(d.noConsent.opened));
ok('dry run reports itself', d.dry.ok === true && d.dry.dryRun === true);
ok('dry run opens no window', d.dry.opened === 0, String(d.dry.opened));

console.log('\n=== rate floor ===');
ok('minimum throttle is 1000ms', d.minThrottle === 1000, String(d.minThrottle));

console.log('\n=== delivery events merge without mutating the caller ===');
ok('delivered applied', d.merge.a === 'delivered');
ok('read applied', d.merge.b === 'read');
ok('falls back to id when messageId is absent', d.merge.c === 'failed');
ok('unknown message ids add nothing', d.merge.len === 3);
ok('the input array was not mutated', d.merge.originalUntouched === true);
ok('a new array is returned', d.merge.newArray === true);

console.log('\n=== this test can fail ===');
ok('the blocked case would fail if ok were hardcoded true', d.blocked.ok === false);
ok('the consent case would fail if the gate were removed', d.noConsent.opened === 0);

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
