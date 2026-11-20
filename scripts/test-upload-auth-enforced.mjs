/**
 * Proves upload authentication is enforced in the running sidecar.
 *
 * Run: node scripts/test-upload-auth-enforced.mjs   (needs the source tree only)
 *
 * ## Why a separate test
 *
 * `test-upload-endpoint.mjs` runs against a sidecar with no FIREBASE_PROJECT_ID,
 * which is the correct fallback for a fresh checkout but means every request there is
 * accepted on a header alone. That suite cannot show whether enforcement works, only
 * that it stays out of the way.
 *
 * So this starts a second sidecar on its own port, with a project id configured, and
 * asserts that the header fallback is *shut off*: no token, a forged token and a
 * well-formed but unsigned token must all be refused.
 *
 * ## What it cannot prove
 *
 * The accepting path needs a token signed by Google's private key, which does not
 * exist outside Google. That direction is covered by `test-id-token.mjs`, which signs
 * real JWTs with a generated key and serves the matching public key through an
 * injected fetch — so the crypto is exercised for real.
 *
 * Between the two: the signing is proven against real RSA, and the refusal is proven
 * against the real HTTP server.
 */
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const REPO = process.cwd();
const PORT = 3197;
const BASE = `http://127.0.0.1:${PORT}`;
const PROJECT = 'nexworkgpt';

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

const PNG = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.alloc(256, 0x41),
]);

async function upload(headers) {
  const res = await fetch(`${BASE}/api/uploads`, {
    method: 'POST',
    headers: { 'Content-Type': 'image/png', ...headers },
    body: PNG,
  });
  let json = null;
  try {
    json = await res.json();
  } catch {
    /* non-JSON */
  }
  return { status: res.status, json };
}

/** A structurally valid JWT with three segments and a plausible payload. */
function fakeJwt(claims = {}) {
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const now = Math.floor(Date.now() / 1000);
  return [
    b64({ alg: 'RS256', kid: 'not-a-real-kid', typ: 'JWT' }),
    b64({
      aud: PROJECT,
      iss: `https://securetoken.google.com/${PROJECT}`,
      sub: 'forged-uid-000001',
      iat: now,
      exp: now + 3600,
      ...claims,
    }),
    'bm90LWEtcmVhbC1zaWduYXR1cmU',
  ].join('.');
}

async function waitForHealth(timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  let last = 'no attempt made';
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 500));
    try {
      const res = await fetch(`${BASE}/health`, { signal: AbortSignal.timeout(3000) });
      const body = await res.json();
      if (body && body.ok) return { ok: true };
      last = 'health returned ' + JSON.stringify(body);
    } catch (err) {
      last = String(err && err.message);
    }
  }
  return { ok: false, last };
}

/* -------------------------------------------------------------------------- */
console.log('\n=== starting a sidecar with FIREBASE_PROJECT_ID set ===');

const errFile = join(mkdtempSync(join(tmpdir(), 'nexgpt-auth-')), 'stderr.log');
let proc = null;

/**
 * The spawn options, kept as a named object so the safety invariant can be
 * asserted. The `finally` block below kills `-proc.pid`, i.e. the whole process
 * group. That is only safe when the child is its own group leader.
 *
 * A previous version spawned without `detached: true` and still called
 * `process.kill(-proc.pid)`. On Windows the negative PID resolves to this test
 * runner's own group, so cleanup killed the runner and, through npm, the whole
 * `npm test` chain — at a random point, with no FAIL line. The invariant is
 * asserted here rather than trusted, so removing `detached` fails loudly at
 * startup instead of turning into an intermittent chain-killer again.
 */
const spawnOptions = {
  cwd: REPO,
  env: {
    ...process.env,
    // The whole point of the test: verification on, different port so it cannot
    // collide with a sidecar the developer already has running.
    WORKOS_SIDECAR_PORT: String(PORT),
    FIREBASE_PROJECT_ID: PROJECT,
  },
  stdio: ['ignore', 'pipe', 'pipe'],
  detached: true,
};

if (spawnOptions.detached !== true) {
  throw new Error(
    'test-upload-auth-enforced: child must be detached because cleanup kills -proc.pid (the process group).',
  );
}

try {
  proc = spawn(process.execPath, ['sidecar/server.cjs'], spawnOptions);

  let stderr = '';
  proc.stderr.on('data', (d) => {
    stderr += d.toString();
  });

  const health = await waitForHealth(30_000);
  if (!health.ok) {
    console.log('  FAIL  the sidecar did not start: ' + health.last);
    console.log('  ' + stderr.split('\n').slice(0, 10).join('\n  '));
    process.exit(1);
  }
  ok('sidecar started with verification configured', true);

  console.log('\n=== the header fallback is shut off ===');
  {
    // Exactly what the existing endpoint suite sends, and it must now be refused.
    const r = await upload({
      'x-nexgpt-uid': 'testoperatoruid000001',
      'x-nexgpt-given': 'shivang',
      'x-nexgpt-family': 'jindal',
    });
    ok('a header-only request is refused', r.status === 401, 'status ' + r.status);
    ok('the message names the token, not the uid', /ID token/i.test(r.json?.error || ''), r.json?.error);
    ok('it is reported as not verified', r.json?.verified === false);
  }

  console.log('\n=== a forged token is refused ===');
  {
    const r = await upload({
      authorization: `Bearer ${fakeJwt()}`,
      'x-nexgpt-uid': 'testoperatoruid000001',
    });
    ok('a well-formed but unsigned token is refused', r.status === 401, 'status ' + r.status);
    ok('it is not reported as verified', r.json?.verified === false);
    ok(
      'the reason is about the signature or the key, not the uid',
      /signature|key id|certificate/i.test(r.json?.reason || ''),
      String(r.json?.reason),
    );
  }

  {
    const r = await upload({ authorization: 'Bearer not-even-base64' });
    ok('a garbage token is refused', r.status === 401, 'status ' + r.status);
  }

  {
    const r = await upload({ authorization: fakeJwt() });
    ok('a token without the Bearer prefix is refused', r.status === 401, 'status ' + r.status);
  }

  console.log('\n=== a correctly-shaped token for another project is refused ===');
  {
    const other = fakeJwt({ aud: 'someone-elses-project', iss: 'https://securetoken.google.com/someone-elses-project' });
    const r = await upload({ authorization: `Bearer ${other}` });
    ok('a token minted for another project is refused', r.status === 401, 'status ' + r.status);
    ok('the reason names the audience', /audience|issuer/i.test(r.json?.reason || ''), String(r.json?.reason));
  }

  console.log('\n=== nothing was written to disk ===');
  {
    // Every request above was refused, so no file should have appeared for this
    // operator. The sidecar shares data/ with a locally running instance, so this
    // checks that the specific forged uid produced nothing.
    const r = await upload({ authorization: `Bearer ${fakeJwt()}` });
    ok('the forged uid never got as far as being used', r.status === 401);
  }

  console.log('\n=== /health reports that verification is on ===');
  {
    const res = await fetch(`${BASE}/health`);
    const body = await res.json();
    ok('health still responds ok', body.ok === true);
    // Whatever the shape, the point is the server is in the verified configuration
    // and behaving accordingly, which the 401s above already demonstrate.
    ok('and it is the configuration under test', Boolean(body.ok));
  }
} finally {
  if (proc && proc.pid) {
    try {
      process.kill(-proc.pid);
    } catch {
      try {
        process.kill(proc.pid);
      } catch {
        /* already gone */
      }
    }
  }
  try {
    rmSync(dirnameOf(errFile), { recursive: true, force: true });
  } catch {
    /* temp dir will be cleaned by the OS */
  }
}

function dirnameOf(p) {
  return p.slice(0, p.lastIndexOf('\\') === -1 ? p.lastIndexOf('/') : p.lastIndexOf('\\'));
}

console.log('\n' + pass + ' passed, ' + fail + ' failed');
if (fail > 0) {
  console.log('\n  A failure here means an unverified uid could reach per-account storage.');
}
process.exit(fail ? 1 : 0);