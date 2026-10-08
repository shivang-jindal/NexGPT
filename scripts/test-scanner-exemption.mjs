/**
 * Proves the Firebase exemption in the dist scanner is narrow.
 *
 * Run: node scripts/test-scanner-exemption.mjs
 *
 * ## Why this needs proving
 *
 * The scanner blocks `AIza...` as a Google API key. The Firebase *web config* key
 * had to be exempted, because it ships by design and without it the app cannot call
 * Auth — and without the exemption, configuring Firebase breaks the build entirely.
 *
 * `AIza...` is also the shape of Google Maps, YouTube and Static API keys, which
 * ARE credentials. So "relax the pattern" would be the wrong fix: it would quietly
 * stop the scanner doing its job for a class of key it exists to catch.
 *
 * The exemption is instead the single value of `VITE_FIREBASE_API_KEY`, read from
 * the environment. That is only safe if a different `AIza...` key is still caught.
 *
 * So this builds a bundle containing each kind of key in turn and asserts the
 * scanner's verdict for each. A test that only checks the passing case would not
 * notice a scanner that had stopped scanning.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = process.cwd();
const DIST = join(ROOT, 'dist');

/** Real-shaped keys. Lengths and characters mirror what Google actually issues. */
const FIREBASE_KEY = 'AIzaSyD-abcdefghijklmnopqrstuvwxyz0123456789';
const MAPS_KEY = 'AIzaSyB4abcdEFGHIjklMNOpqrSTUvwxYZ0123456';
const YOUTUBE_KEY = 'AIzaSyC9xyzABCDEfghIJKLmnOPqrSTUvwxYZ123456';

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

/** Run the scanner against a synthetic bundle and report whether it blocked. */
function scanWith(contents, env) {
  if (!existsSync(DIST)) mkdirSync(DIST, { recursive: true });
  writeFileSync(join(DIST, 'probe.js'), contents, 'utf8');

  const saved = { ...process.env };
  for (const k of ['VITE_FIREBASE_API_KEY', 'VITE_SUPABASE_PUBLISHABLE_KEY']) delete process.env[k];
  Object.assign(process.env, env || {});

  let blocked = false;
  let output = '';
  try {
    execFileSync(process.execPath, [join(ROOT, 'scripts/scan-dist-secrets.mjs')], {
      stdio: 'pipe',
      encoding: 'utf8',
      env: process.env,
    });
  } catch (err) {
    blocked = true;
    const e = err;
    output = (e.stdout || '') + (e.stderr || '');
  } finally {
    for (const k of Object.keys(process.env)) {
      if (!(k in saved)) delete process.env[k];
    }
    Object.assign(process.env, saved);
  }
  return { blocked, output };
}

/* -------------------------------------------------------------------------- */
console.log('\n=== the Firebase web key is allowed through ===');
{
  const r = scanWith(`const cfg={apiKey:"${FIREBASE_KEY}"};export default cfg;`, {
    VITE_FIREBASE_API_KEY: FIREBASE_KEY,
  });
  ok(
    'a bundle carrying the configured Firebase web key passes',
    !r.blocked,
    r.blocked ? 'blocked: ' + r.output.split('\n').filter((l) => /x /.test(l)).join(' ') : '',
  );
}

console.log('\n=== every other Google key is still blocked ===');
{
  const maps = scanWith(`const k="${MAPS_KEY}";export default k;`, {
    VITE_FIREBASE_API_KEY: FIREBASE_KEY,
  });
  ok('a Google Maps key is blocked', maps.blocked, maps.blocked ? '' : 'it was allowed through');
  ok('and it is reported as a Google API key', /Google API key/.test(maps.output));

  const yt = scanWith(`const k="${YOUTUBE_KEY}";export default k;`, {
    VITE_FIREBASE_API_KEY: FIREBASE_KEY,
  });
  ok('a YouTube key is blocked', yt.blocked);

  // The same Firebase-shaped key, but NOT the configured value. This is the case a
  // careless "relax the regex" fix would get wrong.
  const impostor = scanWith(`const k="${FIREBASE_KEY}";export default k;`, {
    VITE_FIREBASE_API_KEY: FIREBASE_KEY.replace(/.$/, 'X'),
  });
  ok(
    'a Firebase-shaped key that is not the configured value is still blocked',
    impostor.blocked,
    impostor.blocked ? '' : 'the exemption matched by shape rather than by value',
  );
}

console.log('\n=== with no Firebase configured, nothing is exempted ===');
{
  const r = scanWith(`const k="${FIREBASE_KEY}";export default k;`, {});
  ok(
    'a Firebase-shaped key is blocked when VITE_FIREBASE_API_KEY is unset',
    r.blocked,
    'an absent config must not weaken the scanner',
  );
}

console.log('\n=== the other credential patterns are untouched ===');
{
  const cases = [
    ['a PEM private key', '-----BEGIN PRIVATE KEY-----\nMIIabc\n-----END PRIVATE KEY-----'],
    ['a Supabase secret key', 'const k="sb_secret_abcdefghijklmnop";'],
    ['an AWS access key id', 'const k="AKIAIOSFODNN7EXAMPLE";'],
    ['a GitHub token', 'const k="ghp_abcdefghijklmnopqrstuvwxyz0123456789";'],
    ['a Slack token', 'const k="xoxb-123456789012-abcdefghijkl";'],
    ['a JWT', 'const k="eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U";'],
  ];
  for (const [label, content] of cases) {
    const r = scanWith(content, { VITE_FIREBASE_API_KEY: FIREBASE_KEY });
    ok(label + ' is still blocked', r.blocked, 'allowed through');
  }
}

console.log('\n=== cleanup ===');
rmSync(join(DIST, 'probe.js'), { force: true });

console.log('\n' + pass + ' passed, ' + fail + ' failed');
if (fail > 0) {
  console.log('\n  A failure here means the Firebase exemption is too broad, or that the');
  console.log('  scanner has stopped catching credentials it is supposed to catch.');
}
process.exit(fail ? 1 : 0);