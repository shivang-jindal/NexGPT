/**
 * Spawns a sidecar for a test, with the Firebase project id deliberately cleared.
 *
 * ## Why these tests need their own sidecar
 *
 * scripts/test-upload-endpoint.mjs and test-upload-client.mjs test the UPLOAD ROUTE:
 * magic-byte sniffing, the filename shape, the 12 MB ceiling, the sequence counter.
 * None of that is an auth question.
 *
 * They send their identity as the `x-nexgpt-uid` header, which the route accepts
 * only when token verification is not configured. That used to be true everywhere,
 * because no project id was set. It stopped being true the moment a real
 * FIREBASE_PROJECT_ID landed in .env.local - verification turned on, the header
 * fallback shut off, and both suites started failing with 401 on every request.
 *
 * The failure was honest but misleading: it looked like the route broke, when in
 * fact the route was working exactly as designed and the tests were asserting
 * against a configuration that no longer existed.
 *
 * It was also invisible in CI. GitHub Actions has no .env.local, so
 * FIREBASE_PROJECT_ID is unset there and these tests have always passed. They
 * only fail on a developer machine that has actually finished setting the app up -
 * which is the machine most likely to run them.
 *
 * ## The fix
 *
 * Start a dedicated sidecar for these suites with FIREBASE_PROJECT_ID removed from
 * its environment, on its own port, so the route is exercised in the
 * verification-off configuration these tests are written for. Auth-on behaviour is
 * covered separately and more strictly by test-upload-auth-enforced.mjs (which
 * asserts the header is REFUSED once a project is configured) and by
 * test-id-token.mjs (which signs its own tokens against a generated key pair).
 *
 * Removing the variable from the child environment is enough: the sidecar calls
 * process.loadEnvFile(), and an existing process.env entry takes precedence over
 * the file. Verified empirically rather than assumed.
 */
import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';

const HEALTH_TIMEOUT_MS = 60_000;

/** Poll until /health answers, so tests never race a slow start. */
async function waitForHealth(base, child, label) {
  const deadline = Date.now() + HEALTH_TIMEOUT_MS;
  let lastError = 'no attempt made';

  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(
        `${label}: sidecar exited early with code ${child.exitCode}.\n` +
          'It printed the reason above; the most common cause is a port already in use.',
      );
    }
    try {
      const res = await fetch(base + '/health', { signal: AbortSignal.timeout(5000) });
      if (res.ok) {
        const body = await res.json();
        if (body && body.ok) return body;
      }
      lastError = 'health endpoint responded but did not report ok';
    } catch (err) {
      lastError = err.message;
    }
    await sleep(400);
  }

  child.kill('SIGKILL');
  throw new Error(`${label}: sidecar never became healthy in ${HEALTH_TIMEOUT_MS / 1000}s. Last error: ${lastError}`);
}

/**
 * Start a sidecar and return `{ base, stop }`.
 *
 * @param {object} opts
 * @param {string} opts.port         Port to listen on. Must differ from 3199 so a
 *                                   developer's running app is never disturbed.
 * @param {string} opts.label        Prefix used in error messages.
 * @param {boolean} [opts.clearProjectId] Remove FIREBASE_PROJECT_ID so the route
 *                                   runs with token verification disabled.
 * @param {Record<string,string>} [opts.extraEnv] Additional environment for the
 *                                   child (e.g. an isolated data directory).
 */
export async function startTestSidecar({ port, label, clearProjectId = true, extraEnv = {} }) {
  const base = `http://127.0.0.1:${port}`;

  // Copy rather than mutate: deleting from process.env here would change the
  // environment of whatever else is running in this process.
  const env = { ...process.env, ...extraEnv };

  if (clearProjectId) {
    // Empty, not deleted. The sidecar calls process.loadEnvFile() on .env.local,
    // and a variable that is *absent* from the child environment gets filled in
    // from that file - so deleting it would hand the project id straight back.
    // An empty value is present, so loadEnvFile leaves it alone, and projectId()
    // treats empty as unconfigured. Both halves of that were verified empirically
    // rather than assumed.
    env.FIREBASE_PROJECT_ID = '';
  }

  // Keep the sidecar off the developer's real data directory if it supports one,
  // and make sure a stale value cannot silently redirect writes.
  env.WORKOS_SIDECAR_PORT = String(port);
  env.WORKOS_SIDECAR_HOST = '127.0.0.1';

  const child = spawn(process.execPath, ['sidecar/server.cjs'], {
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
    cwd: process.cwd(),
  });

  const log = [];
  const tap = (chunk) => {
    const text = String(chunk);
    log.push(text);
    if (process.env.NEXGPT_TEST_VERBOSE) process.stderr.write('[sidecar] ' + text);
  };
  child.stdout.on('data', tap);
  child.stderr.on('data', tap);

  let stopped = false;
  const stop = async () => {
    if (stopped) return;
    stopped = true;
    if (child.exitCode === null) {
      child.kill('SIGKILL');
      // Give the OS a moment to release the socket before the caller exits.
      await sleep(150);
    }
  };

  try {
    await waitForHealth(base, child, label);
  } catch (err) {
    await stop();
    err.message += '\n--- sidecar output ---\n' + log.join('');
    throw err;
  }

  return { base, stop, output: log.join('') };
}