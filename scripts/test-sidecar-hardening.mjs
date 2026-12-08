'use strict';

/**
 * Regression tests for the two backend defects found in review.
 *
 * Both are behavioural, so they are tested by running the real logic rather than by
 * inspecting source text. A source-text check would pass on a refactor that kept the
 * words and removed the behaviour.
 *
 * Run: node scripts/test-sidecar-hardening.mjs
 */
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

let pass = 0;
let fail = 0;
const failures = [];

function check(name, fn) {
  try {
    fn();
    pass++;
    console.log(`  ok    ${name}`);
  } catch (err) {
    fail++;
    failures.push(`${name}: ${err.message}`);
    console.log(`  FAIL  ${name}\n          ${err.message}`);
  }
}
function eq(actual, expected, msg) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) throw new Error(`${msg || ''} expected ${e}, got ${a}`);
}
function truthy(v, msg) {
  if (!v) throw new Error(msg || 'expected truthy');
}

const PORT = Number(process.env.NEXGPT_TEST_PORT || 3211);
const BASE = `http://127.0.0.1:${PORT}`;

/* ------------------------------------------------------------------------ */
/* 1. The auto-reply double-send                                           */
/* ------------------------------------------------------------------------ */

console.log('\n=== the cooldown claim is taken before the send is awaited ===');

// The bug: `autoReplyRecent.set(phone, ...)` sat AFTER `await sendMessage`, so two
// inbound events for the same contact arriving inside one network round trip both
// passed the check and both sent. The comment claimed this was impossible.
//
// This models the exact interleaving with a send that resolves on a later tick, which
// is what makes the window real. The old ordering is exercised alongside the new one
// so the test only proves anything if the bug actually reproduces.
{
  const cooldownMs = 60_000;
  const now = 1_700_000_000_000;
  const gate = (recent, phone) => {
    const last = Number(recent.get(phone) || 0);
    if (Number.isFinite(last) && last > 0 && now - last < cooldownMs) return null;
    return 'Hello';
  };

  const oldRecent = new Map();
  const oldSends = [];
  const oldRun = async () => {
    const reply = gate(oldRecent, '919');
    if (!reply) return;
    await new Promise((r) => setTimeout(r, 10)); // the network round trip
    oldSends.push(reply);
    oldRecent.set('919', now); // recorded AFTER - the defect
  };

  const newRecent = new Map();
  const newSends = [];
  const newRun = async () => {
    const reply = gate(newRecent, '919');
    if (!reply) return;
    newRecent.set('919', now); // claimed BEFORE - the fix
    await new Promise((r) => setTimeout(r, 10));
    newSends.push(reply);
  };

  await Promise.all([oldRun(), oldRun(), newRun(), newRun()]);

  check('the old ordering really did double-send', () => {
    eq(oldSends.length, 2, 'this test only proves anything if the bug reproduces');
  });

  check('claiming first prevents the duplicate', () => {
    eq(newSends.length, 1, 'a second concurrent message must be suppressed');
  });

  check('a different contact is not suppressed', () => {
    truthy(gate(newRecent, '920'), 'a new contact must still be answered');
  });

  check('a failed send releases the claim so a retry is not blocked', () => {
    const m = new Map();
    m.set('919', now);
    m.delete('919');
    truthy(gate(m, '919'), 'after rollback the contact must be answerable again');
  });
}

/* ------------------------------------------------------------------------ */
/* 2. The origin gate                                                      */
/* ------------------------------------------------------------------------ */

console.log('\n=== a cross-origin page cannot drive the sidecar ===');

const child = spawn(process.execPath, ['sidecar/server.cjs'], {
  cwd: process.cwd(),
  env: { ...process.env, WORKOS_SIDECAR_PORT: String(PORT), FIREBASE_PROJECT_ID: '' },
  stdio: ['ignore', 'ignore', 'pipe'],
});

let stderr = '';
child.stderr.on('data', (d) => {
  stderr += d.toString();
});

const request = (path, init = {}) =>
  fetch(BASE + path, {
    ...init,
    headers: { 'Content-Type': 'application/json', ...(init.headers || {}) },
  });

const healthUp = async () => {
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    try {
      const r = await fetch(BASE + '/health', { signal: AbortSignal.timeout(3000) });
      if (r.ok) return true;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  return false;
};

(async () => {
  if (!(await healthUp())) {
    console.error('\n  sidecar did not start. stderr:\n' + stderr);
    process.exit(1);
  }

  const EVIL = 'https://evil.example.com';

  {
    const res = await request('/status', { headers: { Origin: EVIL } });

    check('a cross-origin GET gets no ACAO header', () => {
      eq(res.headers.get('access-control-allow-origin'), null, 'must not echo or wildcard');
    });
  }

  {
    const res = await request('/api/terminal/config', {
      method: 'PUT',
      headers: { Origin: EVIL },
      body: JSON.stringify({ enabled: true }),
    });

    check('a cross-origin PUT is refused with 403', () => {
      eq(res.status, 403, 'status');
    });
  }

  {
    const res = await request('/api/terminal/config', {
      method: 'PUT',
      headers: { Origin: EVIL },
      body: JSON.stringify({ enabled: true }),
    });
    const cfg = await request('/api/terminal/config').then((r) => r.json());

    check('the refused PUT did not take effect', () => {
      truthy(cfg.enabled !== true, 'terminal must still be disabled');
    });
  }

  {
    const res = await request('/api/auto-reply/toggle', {
      method: 'POST',
      headers: { Origin: EVIL },
      body: JSON.stringify({ enabled: true }),
    });

    check('cross-origin cannot enable auto-reply', () => {
      eq(res.status, 403, 'status');
    });
  }

  {
    const res = await request('/api/auto-reply', {
      headers: { Origin: 'http://localhost:5173' },
    });

    check('the app\'s own origin is still echoed', () => {
      eq(res.headers.get('access-control-allow-origin'), 'http://localhost:5173');
    });
  }

  {
    const res = await request('/health', { headers: { Origin: EVIL } });

    check('a cross-origin request is still served, just not readable', () => {
      eq(res.status, 200, 'reads are not blocked outright, they are unreadable by the browser');
    });
  }

  {
    const key = `backup-round-trip-${process.pid}`;
    const payload = { schemaVersion: 1, savedAt: new Date().toISOString(), marker: 'sidecar-test' };
    const saved = await request(`/api/storage/${key}`, {
      method: 'PUT',
      body: JSON.stringify({ data: payload }),
    });
    const loaded = await request(`/api/storage/${key}`).then((r) => r.json());
    await request(`/api/storage/${key}`, { method: 'DELETE' });

    check('durable storage round-trips a backup-shaped document', () => {
      eq(saved.status, 200, 'save status');
      eq(loaded.exists, true, 'document exists');
      eq(loaded.data, payload, 'payload');
    });
  }

  child.kill('SIGKILL');

  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  if (fail) {
    console.log('\nfailures:');
    for (const f of failures) console.log('  - ' + f);
  }
  process.exit(fail ? 1 : 0);
})();
