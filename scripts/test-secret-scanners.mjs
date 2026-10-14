/**
 * Tests for the secret scanners.
 *
 * ## The gap this closes
 *
 * A review found that neither `guard-env.mjs` nor `scan-dist-secrets.mjs` matched a
 * single AI-provider key format - Anthropic (`sk-ant-`), OpenAI (`sk-`), OpenRouter
 * (`sk-or-v1-`). Those are the providers this app actually talks to. An Anthropic key
 * pasted into a `VITE_` variable passed both gates and shipped in the bundle, which is
 * precisely what the gates exist to prevent.
 *
 * The names were equally thin: `VITE_ANTHROPIC_KEY` reads as harmless next to
 * `VITE_FIREBASE_API_KEY`, which is legitimate.
 *
 * ## What a scanner must also NOT do
 *
 * Flag the Firebase web-config key, which is public by design and must ship. A gate that
 * blocks every key is as useless as one that blocks none. Both halves are asserted.
 *
 * Run: node scripts/test-secret-scanners.mjs
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';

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

const root = path.join(process.cwd());
const read = (p) => readFileSync(path.join(root, p), 'utf8');

/** The pattern literals, so the test asserts against the real source. */
function patternsFrom(src, arrayName) {
  const at = src.indexOf(`const ${arrayName} = [`);
  if (at === -1) throw new Error(`${arrayName} not found`);
  const body = src.slice(at, src.indexOf('\n];', at));
  return [...body.matchAll(/\{ re: (\/.*?\/[gimsuy]*), why: '([^']*)'/g)].map((m) => ({
    re: new RegExp(m[1].slice(1, m[1].lastIndexOf('/')), m[1].slice(m[1].lastIndexOf('/') + 1)),
    literal: m[1],
    why: m[2],
  }));
}

const guardSrc = read('scripts/guard-env.mjs');
const scanSrc = read('scripts/scan-dist-secrets.mjs');

const guardValues = patternsFrom(guardSrc, 'SECRET_VALUE_PATTERNS');
const guardNames = patternsFrom(guardSrc, 'SECRET_NAME_PATTERNS');
const scanValues = patternsFrom(scanSrc, 'PATTERNS');

const matchesAny = (text, patterns) => patterns.filter((p) => p.re.test(text)).map((p) => p.why);

/* ------------------------------------------------------------------------ */

console.log('\n=== the AI keys this app supports are caught by both gates ===');

const AI_KEYS = [
  ['Anthropic', 'sk-ant-api03-' + 'A'.repeat(95)],
  ['OpenAI', 'sk-' + 'B'.repeat(48)],
  ['OpenAI project', 'sk-proj-' + 'C'.repeat(60)],
  ['OpenRouter', 'sk-or-v1-' + 'd'.repeat(64)],
];

for (const [label, key] of AI_KEYS) {
  ok(`guard-env catches a${label === 'OpenAI' ? 'n' : ''} ${label} key`, matchesAny(key, guardValues).length > 0, JSON.stringify(matchesAny(key, guardValues)));
  ok(`dist scan catches a${label === 'OpenAI' ? 'n' : ''} ${label} key`, matchesAny(key, scanValues).length > 0, JSON.stringify(matchesAny(key, scanValues)));
}

console.log('\n=== the pre-existing formats still work ===');

for (const [label, value] of [
  ['AWS access key', 'AKIAIOSFODNN7EXAMPLE'],
  ['Slack token', 'xoxb-1234567890-abcdefghij'],
  ['GitHub token', 'ghp_' + 'z'.repeat(36)],
  ['Supabase secret', 'sb_secret_' + 'y'.repeat(30)],
  ['PEM key', '-----BEGIN RSA PRIVATE KEY-----'],
]) {
  ok(`guard-env still catches a ${label}`, matchesAny(value, guardValues).length > 0);
  ok(`dist scan still catches a ${label}`, matchesAny(value, scanValues).length > 0);
}

console.log('\n=== the Firebase web-config key is still allowed ===');

{
  // This one MUST ship. If either gate flags it the build cannot complete.
  const firebaseKey = 'AIzaSyBrI8l4PFQuojdDcx18i-vycOca0cnshlk';
  const hits = matchesAny(firebaseKey, scanValues);
  ok(
    'the dist scan has a rule matching it (so the exemption is load-bearing)',
    hits.length > 0,
    'if this fails the PUBLIC_BY_NAME exemption is dead code',
  );
  ok('guard-env exempts VITE_FIREBASE_API_KEY by name', /'VITE_FIREBASE_API_KEY'/.test(guardSrc));
  ok('dist scan exempts the same name', /VITE_FIREBASE_API_KEY/.test(scanSrc));
}

console.log('\n=== ordinary content is not flagged ===');

{
  const safe = [
    'const data = { sk: value };',
    '// ask the user to paste their key',
    'task-scheduler-v2',
    'risk-low-medium-high',
    'const disclaimer = "no key material here";',
    'import { apiKey } from "./config";',
    'mask-sk-1234',
  ];
  for (const text of safe) {
    ok(`not flagged: ${JSON.stringify(text).slice(0, 44)}`, matchesAny(text, scanValues).length === 0, JSON.stringify(matchesAny(text, scanValues)));
  }
}

console.log('\n=== dangerous variable NAMES are caught ===');

for (const name of [
  'VITE_ANTHROPIC_API_KEY',
  'VITE_OPENAI_KEY',
  'VITE_OPENROUTER_TOKEN',
  'VITE_DB_PASSPHRASE',
  'VITE_SESSION_COOKIE',
  'VITE_SESSION_ID',
  'VITE_LICENSE_KEY',
]) {
  ok(`${name} is rejected`, matchesAny(name, guardNames).length > 0, JSON.stringify(matchesAny(name, guardNames)));
}

console.log('\n=== legitimate public names are still allowed ===');

{
  const allowed = ['VITE_FIREBASE_API_KEY', 'VITE_SUPABASE_PUBLISHABLE_KEY', 'VITE_FIREBASE_APP_ID'];
  const allowAt = guardSrc.indexOf('ALLOWED_PUBLIC');
  ok('ALLOWED_PUBLIC exists', allowAt !== -1);
  for (const name of allowed) {
    ok(`${name} is listed as public`, guardSrc.includes(`'${name}'`), 'missing from ALLOWED_PUBLIC');
  }
}

console.log('\n=== every build script still runs both gates ===');

{
  /*
   * `build:fast` used to be `tsc -b && vite build` - no `guard-env`, no
   * `scan-dist-secrets`. It matched nothing else in the repo, so nothing failed when it
   * was wrong; it was simply a way to ship a bundle without either check.
   *
   * "Fast" should mean skipping the slow type check. The gates are regex passes over a
   * directory and a bundle: they cost milliseconds, and they are the only thing standing
   * between a pasted provider key and a published artefact.
   */
  const pkg = JSON.parse(read('package.json'));
  const scripts = pkg.scripts || {};

  for (const name of ['build', 'build:fast']) {
    const cmd = scripts[name];
    ok(`${name} exists`, typeof cmd === 'string');
    if (typeof cmd !== 'string') continue;
    ok(
      `${name} runs the env guard`,
      /guard-env\.mjs/.test(cmd),
      'a VITE_ variable carrying a real key would reach the bundle',
    );
    ok(
      `${name} runs the dist scan`,
      /scan-dist-secrets\.mjs/.test(cmd),
      'nothing would catch a key that ends up in the emitted bundle',
    );
  }

  ok('build:fast omits only the type check', !/tsc\b/.test(scripts['build:fast'] || ''));
  ok('build includes the type check', /tsc\b/.test(scripts['build'] || ''));

  // `dist` packages the app, so it must route through the gated build rather than
  // reaching for a bare build of its own.
  ok(
    'dist packages via the gated build',
    /npm run build\b/.test(scripts['dist'] || ''),
    'dist must not bypass build',
  );
  ok(
    'dist does not call build:fast',
    !/build:fast/.test(scripts['dist'] || ''),
    'the fast path skips tsc; a shipped installer should be fully checked',
  );
}

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);