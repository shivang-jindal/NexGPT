/**
 * Security tests for the sync policy.
 *
 * Run: node scripts/test-sync-policy.mjs
 *
 * ## How the module under test is loaded
 *
 * `syncPolicy.ts` is TypeScript, but it is *pure* — no imports — so it can be
 * compiled with the project's own TypeScript and imported directly.
 *
 * The previous approach sliced declarations out of the module's source text and
 * evaluated them with `new Function`. It broke three separate times: type
 * annotations, `as const`, and a bare object literal read as a block rather than
 * a value. Each failure was in the *test harness*, never in the code being
 * tested, which is the worst possible ratio — the suite stops being evidence
 * while still looking present. Compiling and importing removes the whole class.
 *
 * ## What is actually being asserted
 *
 * The explicit instruction is that the AI provider key pool lives on local disk
 * only and is never synced. That is a claim about code. These tests are the
 * evidence.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const SOURCE = 'src/shared/services/firebase/syncPolicy.ts';
if (!existsSync(SOURCE)) {
  console.error(`  ABORT: ${SOURCE} not found`);
  process.exit(1);
}

const outDir = mkdtempSync(join(tmpdir(), 'nexgpt-syncpolicy-'));

function compile() {
  const tscBin = join(process.cwd(), 'node_modules', 'typescript', 'bin', 'tsc');
  if (!existsSync(tscBin)) {
    console.error('  ABORT: node_modules/typescript is not installed');
    process.exit(1);
  }

  try {
    execFileSync(
      process.execPath,
      [
        tscBin,
        SOURCE,
        '--outDir',
        outDir,
        '--module',
        'esnext',
        '--target',
        'es2022',
        '--skipLibCheck',
        // The file is self-contained; this keeps tsc from picking up the
        // project tsconfig, which would redirect the output and the module kind.
        '--moduleResolution',
        'bundler',
      ],
      { stdio: 'pipe', cwd: process.cwd(), encoding: 'utf8' },
    );
  } catch (err) {
    console.error('  ABORT: tsc failed');
    const e = /** @type {{ stdout?: string; stderr?: string; message?: string }} */ (err);
    const detail = (e.stdout || '') + (e.stderr || '') || e.message || String(err);
    console.error(detail.trim() || '(no diagnostics captured)');
    process.exit(1);
  }

  // tsc mirrors the source tree under outDir.
  const compiled = join(outDir, 'syncPolicy.js');
  if (!existsSync(compiled)) {
    console.error(`  ABORT: expected output at ${compiled}`);

    process.exit(1);
  }
  return compiled;
}

const moduleUrl = pathToFileURL(compile()).href;
const {
  partition,
  isLocalOnly,
  isSingleton,
  scrubCredentials,
  sanitise,
  isCredentialField,
  isUsableDocId,
  LOCAL_ONLY,
  REMOTE_COLLECTIONS,
  SINGLETONS,
  CREDENTIAL_ALLOW,
  REDACTED,
} = await import(moduleUrl);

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

/** Asserts a needle string appears nowhere in a structure. */
function containsValue(obj, needle) {
  return JSON.stringify(obj).includes(needle);
}

/* ====================================================================== */
console.log('\n=== the headline requirement: the AI key pool never leaves ===');

const snapshot = {
  hydrated: true,
  stockItems: [{ id: 'a1', name: 'Cotton saree', qty: 12 }],
  stockChangeLogs: [{ id: 'l1', delta: 3 }],
  audienceContacts: [{ id: 'c1', phone: '+919999999999', name: 'Asha' }],
  audienceLists: [{ id: 'ls1', name: 'Saraswati' }],
  whatsappSession: { state: 'CONNECTED', pairingToken: 'SECRET-PAIRING-TOKEN' },
  whatsappCampaigns: [{ id: 'w1', body: 'hello' }],
  whatsappMessageLogs: [{ id: 'm1', to: '+919999999999' }],
  messageTemplates: [{ id: 't1', body: 'Hi {{name}}' }],
  aiProviders: [
    { id: 'k1', provider: 'gemini', apiKey: 'AIzaSyREAL-LOOKING-KEY-000000' },
    { id: 'k2', provider: 'openai', apiKey: 'sk-proj-REALSECRET000000' },
  ],
  aiChatSessions: [{ id: 's1', title: 'Draft a follow-up' }],
  activeAiChatId: 's1',
  automationRules: [{ id: 'r1', trigger: 'stock_low' }],
  automationLogs: [{ id: 'al1', at: '2026-01-01' }],
  outOfStockPrompts: [{ id: 'p1', sku: 'X' }],
  restockEntries: [{ id: 'rs1', stockItemId: 'a1', qty: 5, status: 'needed' }],
  appSettings: { appName: 'NexGPT', operatorName: 'Shivang Jindal' },
  localAuditLogs: [{ id: 'au1', what: 'deleted stock' }],
  addStockItem: () => {},
  updateStockItem: () => {},
};

const { remote, local, ignored } = partition(snapshot);

{
  ok('aiProviders is declared local-only', 'aiProviders' in LOCAL_ONLY);
  ok('aiProviders is absent from the remote half', !('aiProviders' in remote));
  ok(
    'no key material survives anywhere in the remote half',
    !containsValue(remote, 'AIzaSy') && !containsValue(remote, 'sk-proj'),
    'a key reached the payload',
  );
  ok('no apiKey field name anywhere in the remote half', !containsValue(remote, 'apiKey'));
  ok('aiProviders stayed in the local half', 'aiProviders' in local);
}

console.log('\n=== other credential-bearing state stays local ===');
{
  ok('whatsappSession is local-only', 'whatsappSession' in LOCAL_ONLY);
  ok('pairing token did not reach the remote half', !containsValue(remote, 'SECRET-PAIRING-TOKEN'));
  ok('localAuditLogs is local-only', 'localAuditLogs' in LOCAL_ONLY);
  ok('activeAiChatId is local-only', 'activeAiChatId' in LOCAL_ONLY);
  ok(
    'isLocalOnly agrees with the list',
    ['aiProviders', 'whatsappSession', 'localAuditLogs', 'activeAiChatId', 'hydrated'].every(
      isLocalOnly,
    ),
  );
}

console.log('\n=== business records do sync ===');
{
  for (const key of [...REMOTE_COLLECTIONS, ...SINGLETONS]) {
    ok('  ' + key + ' is synced', key in remote);
  }
  ok('operator name is part of the synced settings', containsValue(remote.appSettings, 'Shivang'));
  ok('actions are not reported as ignored', !ignored.includes('addStockItem'));
  ok('a single record reaches the remote half intact', remote.stockItems[0].qty === 12);
}

console.log('\n=== mutations: new secret-bearing fields are held back ===');
{
  // The reason the deny list exists. Each is a field someone could add later
  // believing it is ordinary data. An allow-list implementation fails all of these.
  const cases = {
    aiApiKeys: { keys: ['sk-abc'] },
    geminiKeys: [{ apiKey: 'AIza' }],
    whatsappPairingToken: 'tok',
    supabaseServiceRoleKey: 'sb_secret',
    firebaseServiceAccount: { private_key: 'x' },
    smtpPassword: 'hunter2',
    openaiApiKey: 'sk-x',
    stripeSecretKey: 'sk_live_x',
  };
  for (const [key, value] of Object.entries(cases)) {
    const out = partition({ [key]: value });
    ok('  ' + key + ' is NOT synced', !(key in out.remote));
    ok('  ' + key + ' is kept locally', key in out.local || out.ignored.includes(key));
  }
}

console.log('\n=== credential scrubbing (second line of defence) ===');
{
  const names = [
    'apiKey',
    'apikey',
    'secretKey',
    'clientSecret',
    'privateKey',
    'private_key',
    'accessToken',
    'refreshToken',
    'idToken',
    'authToken',
    'bearerToken',
    'password',
    'passwd',
    'serviceRoleKey',
    'stripeSecretKey',
    'openaiApiKey',
    'authorization',
    'signature',
  ];
  for (const n of names) ok('  catches ' + n, isCredentialField(n), 'not matched');

  const safe = [
    'id',
    'name',
    'qty',
    'price',
    'sku',
    'keyword',
    'keywords',
    'sortKey',
    'keyNumber',
    'keyboard',
    'monkey',
    'hockey',
    'address',
    'phone',
    'status',
    'createdAt',
    'operatorName',
    'stockItems',
    'description',
    'category',
    'unit',
  ];
  for (const n of safe) {
    ok('  preserves ' + n, !isCredentialField(n), 'wrongly scrubbed — this would corrupt business data');
  }
}

console.log('\n=== scrubbing reaches nested records ===');
{
  const input = {
    id: 'a1',
    name: 'Cotton saree',
    nested: { deeper: { apiKey: 'sk-leak', keep: 'visible' } },
    list: [{ id: 'l1', apiKey: 'sk-leak2' }],
  };
  const out = scrubCredentials(input);
  ok('top-level apiKey removed', !('apiKey' in out));
  ok('nested apiKey removed', !containsValue(out, 'sk-leak'));
  ok('replaced with a visible marker', containsValue(out, REDACTED));
  ok('sibling at depth preserved', out.nested.deeper.keep === 'visible');
  ok('records inside arrays scrubbed', !containsValue(out, 'sk-leak2'));
  ok('record identity preserved', out.id === 'a1');
  ok('business field preserved', out.name === 'Cotton saree');
}

console.log('\n=== the writer scrubs, not just the helper ===');
{
  // The partition lets stockItems through; the writer is what must scrub it.
  const out = sanitise({ id: 'a1', apiKey: 'sk-nested-leak', qty: 5 });
  ok('sanitise removes a credential from a synced record', !containsValue(out, 'sk-nested-leak'));
  ok('sanitise preserves the rest of the record', out.qty === 5);
}

console.log('\n=== values Firestore rejects are coerced ===');
{
  ok('undefined becomes null', sanitise(undefined) === null);
  ok('NaN becomes null', sanitise(NaN) === null);
  ok('Infinity becomes null', sanitise(Infinity) === null);
  ok('a real number survives', sanitise(12.5) === 12.5);
  ok('zero survives', sanitise(0) === 0);
  ok('null survives', sanitise(null) === null);
  ok('empty string survives', sanitise('') === '');
}

console.log('\n=== document ids are validated before they reach Firestore ===');
{
  ok('a normal id is usable', isUsableDocId('abc123'));
  ok('an id with a slash is rejected', !isUsableDocId('a/b'));
  ok('an empty id is rejected', !isUsableDocId(''));
  ok('a whitespace id is rejected', !isUsableDocId('   '));
  ok('a non-string is rejected', !isUsableDocId(42));
  ok('a non-string object is rejected', !isUsableDocId({ id: 1 }));
}

console.log('\n=== the partition is total: nothing is silently dropped ===');
{
  const inRemote = Object.keys(remote);
  const inLocal = Object.keys(local);
  const overlap = inRemote.filter((k) => inLocal.includes(k));
  ok('no key appears in both halves', overlap.length === 0, overlap.join(', '));

  const arrays = Object.entries(snapshot)
    .filter(([, v]) => Array.isArray(v))
    .map(([k]) => k);
  const missing = arrays.filter((k) => !inRemote.includes(k) && !inLocal.includes(k));
  ok('every collection is accounted for', missing.length === 0, missing.join(', '));
}

console.log('\n=== every LOCAL_ONLY entry justifies itself ===');
{
  for (const [key, reason] of Object.entries(LOCAL_ONLY)) {
    ok('  ' + key + ' explains why', typeof reason === 'string' && reason.length > 15, String(reason));
  }
}

console.log('\n=== singles vs collections are distinguished ===');
{
  ok('appSettings is a singleton', isSingleton('appSettings'));
  ok('stockItems is not', !isSingleton('stockItems'));
  ok('every singleton is not also a collection', SINGLETONS.every((s) => !REMOTE_COLLECTIONS.includes(s)));
}

console.log('\n' + pass + ' passed, ' + fail + ' failed');

rmSync(outDir, { recursive: true, force: true });
process.exit(fail ? 1 : 0);