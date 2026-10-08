/**
 * Test the Firebase config validation.
 *
 * Run: node scripts/test-firebase-config.mjs
 *
 * ## Why this file exists
 *
 * The validator read `import.meta.env` directly, which made it impossible to
 * exercise outside a bundler — so it was only ever checked against the one URL
 * shape its author had in front of them. A regional Realtime Database URL, which
 * is what this project actually uses (asia-southeast1), was rejected.
 *
 * RTDB is optional, so that failure was *silent*: the app worked, sign-in worked,
 * and RTDB simply never became available. Nothing logged an error.
 *
 * ## How the module is loaded
 *
 * Compiled with the project's own TypeScript and imported, the same approach the
 * sync-policy tests use. `config.ts` has no imports, so nothing has to resolve.
 * Earlier tests in this repo tried slicing declarations out of source text and
 * evaluating them with `new Function`; that broke repeatedly on type annotations,
 * `as const`, and `import.meta`.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const SOURCE = 'src/shared/services/firebase/config.ts';
if (!existsSync(SOURCE)) {
  console.error(`  ABORT: ${SOURCE} not found`);
  process.exit(1);
}

const outDir = mkdtempSync(join(tmpdir(), 'nexgpt-fbconfig-'));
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
      '--moduleResolution',
      'bundler',
      // `import.meta.env` is typed by vite/client, which the project tsconfig
      // pulls in globally. This standalone compile sees no tsconfig, so the
      // ambient declaration has to be named explicitly or the source fails with
      // "Property 'env' does not exist on type 'ImportMeta'".
      '--types',
      'vite/client',
    ],
    { stdio: 'pipe', cwd: process.cwd(), encoding: 'utf8' },
  );
} catch (err) {
  console.error('  ABORT: tsc failed');
  const e = err;
  console.error(((e.stdout || '') + (e.stderr || '') || e.message || '').trim());
  process.exit(1);
}

const compiled = join(outDir, 'config.js');
if (!existsSync(compiled)) {
  console.error(`  ABORT: expected ${compiled}`);
  process.exit(1);
}

const { getFirebaseConfig, setEnvSource } = await import(pathToFileURL(compiled).href);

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

/** A complete, realistic web config for this project. */
const BASE = {
  VITE_FIREBASE_API_KEY: 'AIzaSyD-abcdefghijklmnopqrstuvwxyz0123456789',
  VITE_FIREBASE_AUTH_DOMAIN: 'nexworkgpt.firebaseapp.com',
  VITE_FIREBASE_PROJECT_ID: 'nexworkgpt',
  VITE_FIREBASE_STORAGE_BUCKET: 'nexworkgpt.firebasestorage.app',
  VITE_FIREBASE_MESSAGING_SENDER_ID: '123456789012',
  VITE_FIREBASE_APP_ID: '1:123456789012:web:abc123def456',
};

function check(env) {
  setEnvSource(env);
  return getFirebaseConfig();
}

console.log('\n=== a complete config is accepted ===');
{
  const r = check(BASE);
  ok('a full set of values validates', r.ok, r.ok ? '' : r.reason);
  ok('projectId round-trips', r.ok && r.config.projectId === 'nexworkgpt');
  ok('databaseURL is optional', r.ok && r.config.databaseURL === undefined);
  ok('apiKey round-trips unquoted', r.ok && r.config.apiKey === BASE.VITE_FIREBASE_API_KEY);
}

console.log('\n=== Realtime Database URL, both shapes ===');
{
  const legacy = check({
    ...BASE,
    VITE_FIREBASE_DATABASE_URL: 'https://nexworkgpt-default-rtdb.firebasedatabase.app',
  });
  ok('legacy us-central1 URL accepted', legacy.ok, legacy.ok ? '' : legacy.reason);

  // The case that used to fail silently.
  const REGION = 'asia-southeast1';
  const regional = check({
    ...BASE,
    VITE_FIREBASE_DATABASE_URL: `https://nexworkgpt-default-rtdb.${REGION}.firebasedatabase.app`,
  });
  ok(
    'this project\'s regional URL (' + REGION + ') is accepted',
    regional.ok,
    regional.ok ? '' : regional.reason,
  );
  ok(
    'regional URL round-trips intact',
    regional.ok &&
      regional.config.databaseURL ===
        `https://nexworkgpt-default-rtdb.${REGION}.firebasedatabase.app`,
  );

  const trailing = check({
    ...BASE,
    VITE_FIREBASE_DATABASE_URL: 'https://nexworkgpt-default-rtdb.europe-west1.firebasedatabase.app/',
  });
  ok('trailing slash tolerated', trailing.ok, trailing.ok ? '' : trailing.reason);
  ok('trailing slash stripped from the stored value', trailing.ok && !trailing.config.databaseURL.endsWith('/'));

  // A lookalike must still be refused.
  const evil = check({ ...BASE, VITE_FIREBASE_DATABASE_URL: 'https://evil.example.com/db' });
  ok('an unrelated host is refused', !evil.ok);
}

console.log('\n=== credentials pasted by mistake are still refused ===');
{
  // The reason the apiKey shape is validated at all: catching a service-account
  // JSON or an OAuth client secret, either of which would put a real credential
  // into the bundle.
  for (const bad of [
    'sk-abc123secret',
    '-----BEGIN PRIVATE KEY-----',
    'GOCSPX-client-secret-value',
    '1234567890',
  ]) {
    const r = check({ ...BASE, VITE_FIREBASE_API_KEY: bad });
    ok('  refused: ' + bad.slice(0, 34), !r.ok);
  }

  const r = check({ ...BASE, VITE_FIREBASE_AUTH_DOMAIN: 'https://oauth2.googleapis.com/x' });
  ok('an OAuth client secret in authDomain is refused', !r.ok);
  ok('the message names the expected shape', !r.ok && /firebaseapp\.com/.test(r.reason));
}

console.log('\n=== every required variable is reported by name when absent ===');
{
  for (const key of Object.keys(BASE)) {
    const env = { ...BASE };
    delete env[key];
    const r = check(env);
    ok('  missing ' + key + ' is reported', !r.ok && r.missing.includes(key));
  }
  const empty = check({});
  ok('an empty env reports all six', !empty.ok && empty.missing.length === 6);
}

console.log('\n=== copy-paste mess is tolerated ===');
{
  const messy = check({
    ...BASE,
    VITE_FIREBASE_API_KEY: '  "' + BASE.VITE_FIREBASE_API_KEY + '"  ',
  });
  ok('quoted and padded apiKey still validates', messy.ok, messy.ok ? '' : messy.reason);
  ok('the value is cleaned', messy.ok && messy.config.apiKey === BASE.VITE_FIREBASE_API_KEY);
}

setEnvSource(null);
console.log('\n' + pass + ' passed, ' + fail + ' failed');

rmSync(outDir, { recursive: true, force: true });
process.exit(fail ? 1 : 0);