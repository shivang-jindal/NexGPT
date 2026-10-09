/**
 * Tests Firebase ID token verification in the sidecar.
 *
 * Run: node scripts/test-id-token.mjs
 *
 * ## Why real signatures
 *
 * The unit parts - claim checks, decoding, `alg` pinning - are easy to get right by
 * accident. The part that actually matters is the crypto, and a test that only
 * checked claim shapes would pass while the signature verification was broken.
 *
 * So this generates a real RSA key pair, signs real JWTs with it, and serves the
 * matching public key through an injected `fetch` in place of Google's certificate
 * endpoint. Everything below the network boundary is therefore exercised for real:
 * base64url decoding, RSA-SHA256 verification, `kid` lookup, and the cache.
 *
 * The signature is over the original ASCII header.payload segments, which is the
 * detail most hand-rolled JWT code gets wrong, so it is covered explicitly.
 */
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';

const require = createRequire(import.meta.url);
const auth = require('../sidecar/authVerify.cjs');

const crypto = await import('node:crypto');
const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const pem = publicKey.export({ type: 'spki', format: 'pem' });

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');

function sign(claims, kid = 'testkid') {
  const header = b64({ alg: 'RS256', kid, typ: 'JWT' });
  const payload = b64(claims);
  const sig = crypto.sign('RSA-SHA256', Buffer.from(`${header}.${payload}`, 'ascii'), privateKey);
  return `${header}.${payload}.${sig.toString('base64url')}`;
}

const PROJECT = 'nexworkgpt';
const now = Math.floor(Date.now() / 1000);
const env = { FIREBASE_PROJECT_ID: PROJECT };

const goodClaims = (over = {}) => ({
  aud: PROJECT,
  iss: `https://securetoken.google.com/${PROJECT}`,
  sub: 'uid-abc123',
  iat: now,
  exp: now + 3600,
  ...over,
});

/** Stands in for Google's certificate endpoint. */
const fetchImpl = async () => ({ ok: true, json: async () => ({ testkid: pem }) });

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

const verify = (token, extra = {}) => auth.verifyToken(token, { env, fetchImpl, project: PROJECT, ...extra });
const resolve = (req, extra = {}) => auth.resolveOperator(req, { env, fetchImpl, project: PROJECT, ...extra });

const req = (headers) => ({ get: (k) => headers[k.toLowerCase()] ?? '' });

/* -------------------------------------------------------------------------- */
console.log('\n=== a genuine signed token is accepted ===');
{
  auth.resetCertCache();
  const r = await verify(sign(goodClaims()));
  ok('a valid RS256 token verifies', r.ok, r.reason);
  ok('the uid comes from sub', r.ok && r.uid === 'uid-abc123');
}

console.log('\n=== a tampered token is refused ===');
{
  auth.resetCertCache();
  const token = sign(goodClaims());
  const [h, p, s] = token.split('.');
  // Same signature, different claims.
  const forged = Buffer.from(JSON.stringify(goodClaims({ sub: 'someone-elses-uid' }))).toString(
    'base64url',
  );
  const r = await verify(`${h}.${forged}.${s}`);
  ok('claims swapped under a real signature are refused', !r.ok);
  ok('and the reason names the signature', /signature/.test(r.reason || ''), r.reason);

  const truncated = `${h}.${p}.${s.slice(0, -4)}`;
  const r2 = await verify(truncated);
  ok('a truncated signature is refused', !r2.ok);
}

console.log('\n=== algorithm confusion is refused ===');
{
  auth.resetCertCache();
  // `alg: none` is the classic JWT bypass: no signature required at all.
  const none = `${b64({ alg: 'none', typ: 'JWT' })}.${b64(goodClaims())}.`;
  const r = await verify(none);
  ok('alg:none is refused', !r.ok);
  ok('and the reason names the algorithm', /algorithm/.test(r.reason || ''), r.reason);

  // An HMAC token signed with the public key as a shared secret must not pass.
  const h = b64({ alg: 'HS256', kid: 'testkid', typ: 'JWT' });
  const pl = b64(goodClaims());
  const hmac = crypto.createHmac('sha256', pem).update(`${h}.${pl}`).digest('base64url');
  const r2 = await verify(`${h}.${pl}.${hmac}`);
  ok('HS256 is refused, not silently verified as RS256', !r2.ok);
}

console.log('\n=== claims are pinned to the project ===');
{
  auth.resetCertCache();
  const cases = [
    ['expired', goodClaims({ exp: now - 600 }), /expired/],
    ['wrong audience', goodClaims({ aud: 'otherproject' }), /audience/],
    ['wrong issuer', goodClaims({ iss: 'https://evil.example.com' }), /issuer/],
    ['no expiry', (() => { const c = goodClaims(); delete c.exp; return c; })(), /expiry/],
    ['no subject', (() => { const c = goodClaims(); delete c.sub; return c; })(), /subject/],
    ['empty subject', goodClaims({ sub: '' }), /subject/],
    ['issued far in the future', goodClaims({ iat: now + 99999 }), /future/],
  ];
  for (const [label, claims, expected] of cases) {
    const r = await verify(sign(claims));
    ok(`  ${label} is refused`, !r.ok && expected.test(r.reason || ''), `reason=${r.reason}`);
  }
}

console.log('\n=== clock skew is tolerated, expiry is not ===');
{
  auth.resetCertCache();
  // A token that expired five seconds ago should still pass: machines drift.
  const barelyExpired = await verify(sign(goodClaims({ exp: now - 5 })));
  ok('a token 5s past expiry still verifies', barelyExpired.ok, barelyExpired.reason);

  const wellPast = await verify(sign(goodClaims({ exp: now - 300 })));
  ok('one 300s past expiry does not', !wellPast.ok);
}

console.log('\n=== a token signed by a different key is refused ===');
{
  auth.resetCertCache();
  const other = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const h = b64({ alg: 'RS256', kid: 'testkid', typ: 'JWT' });
  const p = b64(goodClaims());
  const sig = crypto.sign('RSA-SHA256', Buffer.from(`${h}.${p}`, 'ascii'), other.privateKey);
  const r = await verify(`${h}.${p}.${sig.toString('base64url')}`);
  ok('a signature from another key is refused', !r.ok);
  ok('and it is reported as a signature failure', /signature/.test(r.reason || ''), r.reason);
}

console.log('\n=== an unknown key id is refused ===');
{
  auth.resetCertCache();
  const r = await verify(sign(goodClaims(), 'kid-we-do-not-have'));
  ok('an unknown kid is refused', !r.ok);
  ok('and it is reported as such', /key id/.test(r.reason || ''), r.reason);
}

console.log('\n=== garbage input never throws ===');
{
  auth.resetCertCache();
  const junk = ['', 'not-a-token', 'a.b', 'a.b.c.d', '...', 'x'.repeat(20000), null, undefined, 42];
  for (const value of junk) {
    let threw = false;
    let r;
    try {
      r = await verify(value);
    } catch {
      threw = true;
    }
    ok(`  ${JSON.stringify(String(value)).slice(0, 24)} is handled`, !threw && r.ok === false);
  }
}

console.log('\n=== the uid comes from the token, never the header ===');
{
  auth.resetCertCache();
  const token = sign(goodClaims());

  const agreed = await resolve(
    req({ authorization: `Bearer ${token}`, 'x-nexgpt-uid': 'uid-abc123' }),
  );
  ok('a matching header verifies', agreed.verified && agreed.uid === 'uid-abc123');

  const forged = await resolve(
    req({ authorization: `Bearer ${token}`, 'x-nexgpt-uid': 'someone-elses-uid' }),
  );
  ok('a forged header is rejected outright', forged.uid === null && !forged.verified);
  ok('and the reason says so', /disagrees/.test(forged.reason || ''), forged.reason);

  const noHeader = await resolve(req({ authorization: `Bearer ${token}` }));
  ok('no header at all is fine — the token is the authority', noHeader.verified);

  const noToken = await resolve(req({ 'x-nexgpt-uid': 'uid-abc123' }));
  ok('a bare uid with no token is refused', !noToken.verified && noToken.uid === null);
}

console.log('\n=== with no project configured, verification is off and says so ===');
{
  // This is the branch a fresh checkout runs in. It must preserve the previous
  // behaviour rather than refusing every upload, and it must not claim to be
  // authenticated.
  const bare = { env: {} };
  const off = await auth.resolveOperator(
    req({ 'x-nexgpt-uid': 'uid-abc123' }),
    { ...bare, fetchImpl },
  );
  ok('the header is used as a fallback', off.uid === 'uid-abc123');
  ok('but it is NOT reported as verified', off.verified === false);
  ok('and the reason is explicit', /not configured/.test(off.reason || ''), off.reason);

  ok('verificationEnabled is false with no project', auth.verificationEnabled({}) === false);
  ok('and true with one', auth.verificationEnabled(env) === true);

  // A malformed project id must not be accepted as a project.
  ok('a junk project id does not enable verification', auth.verificationEnabled({ FIREBASE_PROJECT_ID: 'not a project' }) === false);
  ok('a too-short one does not either', auth.verificationEnabled({ FIREBASE_PROJECT_ID: 'ab' }) === false);

  // The VITE_ fallback was removed, and this is the regression that motivated it:
  // CI writes a placeholder project id, which silently switched verification on
  // and refused every header-only upload.
  ok('a VITE_ project id does NOT enable verification', auth.verificationEnabled({ VITE_FIREBASE_PROJECT_ID: PROJECT }) === false);
  ok('even when the server one is absent', auth.projectId({ VITE_FIREBASE_PROJECT_ID: PROJECT }) === '');
}

console.log('\n=== certificates are cached, and refetched for an unknown kid ===');
{
  auth.resetCertCache();
  let fetches = 0;
  const countingFetch = async () => {
    fetches++;
    return { ok: true, json: async () => ({ testkid: pem }) };
  };

  await verify(sign(goodClaims()), { fetchImpl: countingFetch });
  const afterFirst = fetches;
  ok('the first token fetches certificates', afterFirst === 1, 'fetches=' + afterFirst);

  await verify(sign(goodClaims()), { fetchImpl: countingFetch });
  ok('a second token reuses the cache', fetches === 1, 'fetches=' + fetches);

  // A rotation: the new kid is unknown, so one refetch must happen and succeed.
  await verify(sign(goodClaims(), 'rotated-kid'), { fetchImpl: countingFetch });
  ok('an unknown kid triggers exactly one refetch', fetches === 2, 'fetches=' + fetches);
}

console.log('\n=== an unreachable certificate endpoint denies, not allows ===');
{
  auth.resetCertCache();
  const brokenFetch = async () => {
    throw new Error('network down');
  };
  const r = await verify(sign(goodClaims()), { fetchImpl: brokenFetch });
  ok('an unreachable endpoint refuses the token', !r.ok);
  ok('and the reason mentions the certificates', /certificate/i.test(r.reason || ''), r.reason);
}

console.log('\n=== decodeToken is structural only ===');
{
  const parts = auth.decodeToken(sign(goodClaims()));
  ok('it returns the three parts', Boolean(parts.header && parts.payload && parts.signature));
  ok('it does not decide trust', typeof parts.signature === 'object');
  let threw = false;
  try {
    auth.decodeToken('not.a.token');
  } catch {
    threw = true;
  }
  ok('it throws on malformed input rather than returning junk', threw);
}

console.log('\n' + pass + ' passed, ' + fail + ' failed');
if (fail > 0) {
  console.log('\n  A failure here means a forged token could reach per-account storage,');
  console.log('  or a genuine one could not. Both are worse than the previous state.');
}

process.exit(fail ? 1 : 0);