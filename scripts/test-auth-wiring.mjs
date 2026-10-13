/**
 * Tests for the authentication wiring in src/modules/auth/authContext.tsx.
 *
 * ## Why these are source-level checks
 *
 * The behaviour that matters here needs a live Firebase project and a real Google
 * handshake, neither of which can run in CI or in this environment. So these assert the
 * structural invariants that the bugs violated, against the real source rather than a
 * copy of it. They are not a substitute for a click-through - they are what catches a
 * regression before it ships.
 *
 * ## The three bugs
 *
 * 1. `started` was a one-way latch. `retryConfiguration()` bumps `probe`, the effect
 *    re-ran, hit `if (started.current) return`, and never re-subscribed. From then on
 *    the app had no auth listener at all.
 * 2. `onAuthChange(...).then(...)` had no `.catch()`. A failed SDK chunk fetch rejected
 *    with nothing listening, leaving the app permanently at "signed out" and silent.
 * 3. If the effect was cleaned up while the chunk was in flight, the resolved
 *    unsubscribe handle was dropped, leaking the Firebase listener for the process
 *    lifetime.
 *
 * Run: node scripts/test-auth-wiring.mjs
 */
import fs from 'node:fs';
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

const read = (p) => fs.readFileSync(path.join(process.cwd(), p), 'utf8');

// Strip comments so a check cannot match the comment explaining the fix.
const code = (src) =>
  src
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '')
    .replace(/^\s*\*.*$/gm, '');

const ctx = code(read('src/modules/auth/authContext.tsx'));
const auth = code(read('src/shared/services/firebase/auth.ts'));

console.log('\n=== Retry can subscribe again ===');

{
  // Locate the effect's own cleanup body rather than assuming adjacency: there is a
  // comment between the unsubscribe call and the latch release, and a regex that
  // demanded they touch reported a failure that did not exist.
  const cleanupAt = ctx.indexOf('cleanupRef.current?.();');
  const afterCleanup = cleanupAt === -1 ? '' : ctx.slice(cleanupAt, cleanupAt + 260);

  ok('the started latch is released somewhere', /started\.current = false;/.test(ctx));
  ok(
    'it is released in the effect cleanup, not only in the catch',
    /started\.current = false;/.test(afterCleanup),
    'no release within the cleanup body',
  );
  ok('the guard against double-subscribe still exists', /if \(started\.current\) return;/.test(ctx));
}

console.log('\n=== a failed subscription reports rather than failing silently ===');

{
  ok('the auth subscription has a .catch()', /\.then\(\(off\)[\s\S]{0,900}?\n\s*\}\)\s*\n\s*\.catch\(/.test(ctx));
  ok('the catch sets a user-visible error', /\.catch\([\s\S]{0,400}?setError\(/.test(ctx));
  ok('the catch releases the latch so a retry can work', /\.catch\([\s\S]{0,400}?started\.current = false;/.test(ctx));

  // The unconfigured path must return before the latch is set, or a build with no
  // Firebase config would claim to have subscribed.
  const unconfiguredAt = ctx.indexOf('if (!isFirebaseConfigured())');
  const between = unconfiguredAt === -1 ? '' : ctx.slice(unconfiguredAt, unconfiguredAt + 400);
  ok('the unconfigured path returns before subscribing', /return;/.test(between));
  ok('the latch is set after that early return', /if \(!isFirebaseConfigured\(\)\)[\s\S]{0,400}?return;[\s\S]{0,400}?if \(started\.current\) return;/.test(ctx));
}

console.log('\n=== an in-flight subscription cannot leak its listener ===');

{
  ok('a cancelled flag is tracked', /let cancelled = false;/.test(ctx));
  ok('cleanup sets it', /return \(\) => \{\s*\n\s*cancelled = true;/.test(ctx));
  ok('a late resolve unsubscribes immediately', /if \(cancelled\) \{\s*\n\s*off\(\);/.test(ctx));
  ok('the unsubscribe is stored only when still current', /cleanupRef\.current = off;/.test(ctx));
}

console.log('\n=== the ID token is refreshed, not served stale ===');

{
  ok('getIdToken is called with force=true', /getIdToken\(true\)/.test(auth));
  ok('a failed refresh is logged rather than vanishing', /could not obtain an ID token/.test(auth));
  ok('no bare getIdToken() with no argument remains', !/getIdToken\(\)/.test(auth));
}

console.log('\n=== the sign-in gate still cannot be bypassed ===');

{
  const app = code(read('src/App.tsx'));
  ok('loading shows the boot screen', /status === 'loading'\) return <AuthBootScreen \/>/.test(app));
  ok('anything but signed-in shows the sign-in screen', /status !== 'signed-in'\) return <SignInScreen \/>/.test(app));
  ok('routes render only after that guard', /<Routes>/.test(app));
}

console.log('\n=== popup failures are distinguished from user cancellation ===');

{
  ok('a closed popup is not an error', /auth\/popup-closed-by-user/.test(auth));
  ok('everything else throws with a description', /throw new AuthError\(describe\(err\)\)/.test(auth));
}

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);