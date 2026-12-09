/**
 * Server-side Supabase access for the NexGPT backend.
 *
 * ## Trust boundary
 *
 * This file runs in Node, inside the local backend, and is the ONLY place in
 * the project permitted to touch a privileged key. It reads
 * `SUPABASE_SERVICE_ROLE_KEY` from `process.env`. That variable carries no
 * `VITE_` prefix, so Vite cannot inline it into the browser bundle, and
 * `vite.config.mts` denies `.env*` to the dev server filesystem.
 *
 * The service-role key **bypasses Row Level Security**. Any query issued with
 * it must therefore do its own authorisation. Prefer the publishable key plus
 * RLS even here unless you specifically need to bypass policies (admin
 * provisioning, migrations, background jobs that must run regardless of user).
 *
 * ## What this module will not do
 *
 * It defines no tables, runs no migrations, and issues no queries. It reports
 * configuration state and runs the same two read-only liveness checks the
 * browser can run, so the operator can confirm the backend half of the wiring.
 */

'use strict';

const path = require('path');

/** Keys that are explicitly NOT acceptable as a service-role substitute. */
const PUBLISHABLE_PREFIXES = ['sb_publishable_', 'sb_secret_'];

function clean(value) {
  return typeof value === 'string' ? value.trim().replace(/^["']|["']$/g, '') : '';
}

/**
 * Reads Supabase configuration from the environment.
 *
 * `SUPABASE_URL` is shared with the browser variable. If only the `VITE_`
 * version is set, it is read from `.env.local` directly as a convenience —
 * see `loadEnvFiles`.
 */
function readConfig() {
  const url = clean(process.env.SUPABASE_URL) || clean(process.env.VITE_SUPABASE_URL);
  const serviceKey = clean(process.env.SUPABASE_SERVICE_ROLE_KEY);

  const missing = [];
  if (!url) missing.push('SUPABASE_URL');
  if (!serviceKey) missing.push('SUPABASE_SERVICE_ROLE_KEY');

  return { url, serviceKey, missing };
}

/**
 * Classifies the service key without revealing it.
 *
 * Guards against the most damaging mistake available here: pasting the
 * publishable key into the service-role variable and then assuming privileged
 * access, which would silently produce RLS-bypassing behaviour that never
 * happens — or, worse, the reverse, believing you have admin rights you lack.
 */
function classifyKey(key) {
  if (!key) return { present: false, kind: 'none', warning: null };
  for (const p of PUBLISHABLE_PREFIXES) {
    if (key.startsWith(p)) {
      return {
        present: true,
        kind: 'publishable',
        warning:
          'SUPABASE_SERVICE_ROLE_KEY holds a publishable/secret-prefixed key. It will NOT bypass RLS. If you intended elevated access, use the service_role key from the Supabase dashboard.',
      };
    }
  }
  // Legacy Supabase keys are JWTs; a service_role JWT has this claim.
  if (key.startsWith('eyJ')) {
    let role = null;
    try {
      const payload = key.split('.')[1];
      if (payload) role = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')).role;
    } catch {
      /* unparseable JWT; fall through */
    }
    if (role === 'anon' || role === 'authenticated') {
      return {
        present: true,
        kind: role,
        warning: `SUPABASE_SERVICE_ROLE_KEY holds a legacy "${role}" key, which is subject to RLS. Use the service_role key for elevated access.`,
      };
    }
    if (role === 'service_role') return { present: true, kind: 'service_role', warning: null };
  }
  return { present: true, kind: 'unknown', warning: null };
}

/** Host only. The full URL is never returned because it can carry a token. */
function hostOf(url) {
  try {
    return new URL(url).host;
  } catch {
    return null;
  }
}

const TIMEOUT_MS = 8000;

async function timedFetch(url, headers) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    return await fetch(url, { headers, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

/** Two read-only checks: project liveness, and whether the key is accepted. */
async function runProbe() {
  const { url, serviceKey } = readConfig();
  if (!url || !serviceKey) {
    return { outcome: 'skipped', host: url ? hostOf(url) : null, steps: [], summary: 'Supabase is not configured on the backend. See /api/supabase/status for what is missing.' };
  }

  const steps = [];
  const push = (name, outcome, status, detail, ms) => steps.push({ name, outcome, status, detail, ms });

  let t = Date.now();
  try {
    const res = await timedFetch(`${url}/auth/v1/health`, {});
    push('Auth service', res.ok ? 'ok' : 'failed', res.status, res.ok ? 'Reachable and healthy.' : `HTTP ${res.status}.`, Date.now() - t);
  } catch (err) {
    push('Auth service', 'failed', null, describe(err), Date.now() - t);
  }

  t = Date.now();
  try {
    const res = await timedFetch(`${url}/rest/v1/`, {
      apikey: serviceKey,
      Authorization: `Bearer ${serviceKey}`,
      Accept: 'application/openapi+json',
    });
    let detail;
    if (res.ok) detail = 'Reachable; the backend key was accepted.';
    else if (res.status === 401 || res.status === 403) detail = 'Reached the project but the key was rejected. Check SUPABASE_SERVICE_ROLE_KEY.';
    else detail = `HTTP ${res.status}.`;
    push('Data API (key check)', res.ok ? 'ok' : 'failed', res.status, detail, Date.now() - t);
  } catch (err) {
    push('Data API (key check)', 'failed', null, describe(err), Date.now() - t);
  }

  const allOk = steps.length > 0 && steps.every((s) => s.outcome === 'ok');
  return {
    outcome: allOk ? 'ok' : 'failed',
    host: hostOf(url),
    steps,
    summary: allOk ? 'Backend can reach the project and its key is accepted.' : 'One or more checks failed — see the steps above.',
  };
}

function describe(err) {
  if (err && err.name === 'AbortError') return `No response within ${TIMEOUT_MS / 1000}s.`;
  if (err instanceof TypeError) return 'Network error. Check SUPABASE_URL, connectivity, and any firewall or VPN.';
  return (err && err.message) || 'Unknown error.';
}

/** Configuration report. Contains no key material of any kind. */
function status() {
  const { url, serviceKey, missing } = readConfig();
  const key = classifyKey(serviceKey);
  return {
    configured: missing.length === 0,
    missing,
    host: url ? hostOf(url) : null,
    serviceKeyPresent: key.present,
    serviceKeyKind: key.kind,
    warning: key.warning,
    /** Where the browser gets its key from, for display only. */
    browserKeySource: 'VITE_SUPABASE_PUBLISHABLE_KEY',
    note: 'The browser only ever receives the publishable key. Row Level Security is the authorisation boundary.',
  };
}

/**
 * Loads environment files into `process.env` without overriding anything
 * already set.
 *
 * Plain `node` does not read `.env` files, so the backend would otherwise never
 * see the values the operator just wrote.
 *
 * Search order, lowest precedence first:
 *   development   <root>/.env  then  <root>/.env.local
 *   packaged      <userData>/.env
 *
 * The packaged branch is the important one: no env file is ever shipped inside
 * the application, so a service-role key must be supplied by the operator in
 * their own profile directory, or via real OS environment variables. Both are
 * outside the installation and outside the renderer's reach.
 *
 * `process.loadEnvFile` exists in Node 20.12+/21.7+; on older runtimes this is
 * a no-op and real environment variables are used instead.
 */
function loadEnvFiles(root, paths) {
  if (typeof process.loadEnvFile !== 'function') return false;

  const candidates = paths && paths.packaged
    ? [paths.userEnvFile]
    : [path.join(root, '.env'), path.join(root, '.env.local')];

  let loaded = false;
  for (const file of candidates) {
    try {
      // Never read from inside app.asar: it is read-only and, more to the
      // point, an env file must not be part of the distributed artefact.
      if (/[\\/]app\.asar([\\/]|$)/.test(file)) continue;
      if (fsExists(file)) {
        process.loadEnvFile(file);
        loaded = true;
      }
    } catch {
      /* malformed or unreadable; fall back to real env */
    }
  }
  return loaded;
}

function fsExists(file) {
  try {
    return require('fs').existsSync(file);
  } catch {
    return false;
  }
}

module.exports = { status, runProbe, loadEnvFiles, readConfig, classifyKey };
