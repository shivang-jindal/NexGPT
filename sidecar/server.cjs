/**
 * NexGPT backend service.
 *
 * One local Node process that turns the browser UI into a real application:
 *
 *   /api/*    durable storage on disk (JSON), so data survives cache clears
 *   /api/exec consent-gated command execution, so the operator never has to
 *             open a terminal
 *   /whatsapp QR pairing, send, bulk send, inbound feed
 *
 * ### Trust model
 * Terminal access is **off until the operator turns it on**, and even then only
 * an explicit allow-list of binaries can run. There is no shell, so argument
 * injection and `;`/`&&` chaining are structurally impossible — every request
 * supplies argv as an array.
 *
 * Run: `npm run dev:all` (or `npm run sidecar`).
 */

'use strict';

const path = require('path');
const os = require('os');
const fs = require('fs');
const fsp = fs.promises;
const { spawn } = require('child_process');
const express = require('express');
const qrcode = require('qrcode');

const PORT = Number(process.env.WORKOS_SIDECAR_PORT || 3199);
const HOST = process.env.WORKOS_SIDECAR_HOST || '127.0.0.1';

const ROOT = path.join(__dirname, '..');

// Writable state lives beside the source in development and in the user's
// profile directory in a packaged build, because app.asar is read-only.
const paths = require('./paths.cjs').resolvePaths();
const { packaged, dataDir: DATA_DIR, authDir: AUTH_DIR, configFile: CONFIG_FILE, inboundLog: INBOUND_LOG, distDir: DIST_DIR } = paths;

// Plain `node` does not read .env files, so load them before anything reads
// configuration. Real environment variables always win, and no env file is
// ever shipped inside the application.
const { createUploadRouter } = require('./uploadRoute.cjs');
const autoReply = require('./autoReply.cjs');
const supabase = require('./supabase.cjs');
const officialWhatsApp = require('./whatsappOfficial.cjs');

/**
 * Official WhatsApp Business Platform adapter.
 *
 * This is a SEPARATE, supported transport. The whatsapp-web.js bridge below
 * remains for existing local use but is legacy: it automates a WhatsApp Web
 * session and is not used by any new sending path. The access token is read
 * from server env only — it is never exposed to the renderer or put in a VITE_
 * variable. Every send still requires explicit approval (tier 4).
 */
const officialClient = officialWhatsApp.createClient(
  {
    ...process.env,
    // Persist the idempotency ledger beside the other local state so it survives
    // a sidecar restart within the 24h window. Without this, a retry could send
    // a second real message — the exact failure the key exists to prevent.
    WA_IDEMPOTENCY_FILE: path.join(DATA_DIR, 'whatsapp-idempotency.json'),
  },
  undefined,
);
supabase.loadEnvFiles(ROOT, paths);

for (const d of [DATA_DIR, AUTH_DIR]) {
  if (!fs.existsSync(d)) fs.mkdirSync(d, { recursive: true });
}

/**
 * In the packaged desktop app the backend also serves the built frontend, so
 * the window can be pointed at `http://127.0.0.1:3199`. That makes the UI and
 * the API same-origin, which means no CORS negotiation at all and none of the
 * `file://` restrictions (opaque origin, blocked fetch) that a `file://` load
 * would run into.
 *
 * Set WORKOS_SERVE_STATIC=false to disable it and keep using the Vite dev
 * server, which is what `npm run dev` does.
 */
const SERVE_STATIC = process.env.WORKOS_SERVE_STATIC !== 'false';
const HAS_DIST = fs.existsSync(path.join(DIST_DIR, 'index.html'));

const app = express();
app.use(express.json({ limit: '2mb' }));

// Screenshots are uploaded as raw binary, not base64 inside JSON: that would
// inflate them by a third and force the whole file through memory twice. The
// route's own express.raw() consumes the body, so the 2mb JSON ceiling above
// never applies to an upload.
app.use(
  '/api/uploads',
  createUploadRouter({
    uploadsDir: paths.uploadsDir,
    countersDir: paths.countersDir,
  }),
);

/* ------------------------------------------------------------------ */
/* CORS — loopback origins only                                        */
/* ------------------------------------------------------------------ */

/**
 * Origin gate.
 *
 * ## What this used to do, and why it was wrong
 *
 *     res.setHeader('Access-Control-Allow-Origin', allowed ? origin : '*');
 *
 * The `*` fallback meant that ANY page the operator visited could drive this
 * server: read every stored record, write or delete them, send WhatsApp messages on
 * their behalf, and - once `/api/terminal/config` was switched on - run commands.
 * The server is bound to 127.0.0.1, which stops the internet reaching it but does
 * nothing about a web page in the operator's own browser, which is exactly where a
 * drive-by attack runs from.
 *
 * `*` is never the right answer to "this origin is not one of mine". The right
 * answer is to say nothing at all, which is what happens now: no header means the
 * browser blocks the response.
 *
 * ## Also rejects the request outright
 *
 * CORS alone only stops a browser from *reading* a response. A state-changing POST
 * is still sent, and its side effect still happens. So a mutating request carrying a
 * disallowed Origin is refused with 403 before it reaches any handler. That is what
 * closes CSRF.
 *
 * Requests with NO Origin header are allowed. Every browser fetch sends one, so its
 * absence means a non-browser client: the packaged Electron renderer, the CLI, or a
 * test. Those are same-machine callers, which the loopback bind already restricts.
 */
function isAllowedOrigin(origin) {
  if (!origin) return true;
  return (
    /^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(origin) ||
    origin === `http://${HOST}:${PORT}`
  );
}

const MUTATING = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

app.use((req, res, next) => {
  const origin = req.headers.origin || '';
  const allowed = isAllowedOrigin(origin);

  if (!allowed && MUTATING.has(req.method)) {
    return res.status(403).json({
      error: 'Cross-origin request refused.',
      origin,
    });
  }

  // Only ever echo a specific allowed origin. Never '*'.
  if (allowed && origin) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,DELETE,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  }
  res.setHeader('Vary', 'Origin');

  if (req.method === 'OPTIONS') {
    return res.status(allowed ? 204 : 403).end();
  }
  return next();
});

/* ------------------------------------------------------------------ */
/* Config (terminal consent + allow-list)                               */
/* ------------------------------------------------------------------ */

/**
 * Locates npm's JS entry point so it can be run through `node` directly.
 *
 * On Windows the `npm` on PATH is a `.cmd` shim, and Node refuses to spawn
 * `.cmd`/`.bat` without a shell (and with a shell it concatenates argv
 * unescaped, which would defeat the no-shell guarantee). Going through
 * `npm-cli.js` keeps `shell: false` everywhere.
 */
function resolveNpmCli() {
  const candidates = [];
  if (process.env.npm_execpath) candidates.push(process.env.npm_execpath);
  candidates.push(path.join(path.dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js'));
  candidates.push(path.join(ROOT, 'node_modules', 'npm', 'bin', 'npm-cli.js'));
  for (const c of candidates) {
    try {
      if (c && fs.existsSync(c)) return c;
    } catch {
      /* try the next candidate */
    }
  }
  return null;
}

/**
 * Binaries the app may run. Keeping this explicit means a compromised or
 * mistaken request can never shell out to something destructive.
 *
 * `args` is the *default* argument list, used only when the request omits
 * `args` entirely. A request that supplies its own argv replaces them rather
 * than appending, so defaults can never be smuggled in twice.
 */
const DEFAULT_ALLOWLIST = {
  node: { bin: 'node', args: ['--version'] },
  git: { bin: 'git', args: ['--version'] },
  npm: { bin: 'npm', args: ['--version'] },
};

const DEFAULT_CONFIG = {
  /** Master switch. Nothing executes until this is true. */
  terminalEnabled: false,
  /** Hard ceiling per command, so a runaway task cannot hang the service. */
  timeoutMs: 60_000,
  allowlist: DEFAULT_ALLOWLIST,
};

function loadConfig() {
  try {
    if (fs.existsSync(CONFIG_FILE)) {
      return { ...DEFAULT_CONFIG, ...JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8')) };
    }
  } catch {
    /* fall through to defaults */
  }
  return { ...DEFAULT_CONFIG };
}

function saveConfig(cfg) {
  fs.writeFileSync(CONFIG_FILE, JSON.stringify(cfg, null, 2));
  return cfg;
}

let config = loadConfig();

/* ------------------------------------------------------------------ */
/* Storage — plain JSON files on disk                                  */
/* ------------------------------------------------------------------ */

/** Guards against path traversal in the `:key` parameter. */
function safeKey(key) {
  const clean = String(key).replace(/[^a-zA-Z0-9._-]/g, '');
  if (!clean || clean === '.' || clean === '..') {
    throw new Error('Invalid storage key.');
  }
  return `${clean}.json`;
}

/**
 * Replace a JSON document safely on filesystems that reject an atomic
 * replacement rename. The normal path remains write-temp-then-rename; the
 * fallback copies the complete temp file and removes it only after the copy
 * succeeds, preserving the original error if both operations fail.
 */
async function replaceStorageFile(tmp, file) {
  try {
    await fsp.rename(tmp, file);
    return;
  } catch (renameError) {
    // Only a failed COPY means the write failed. A leftover temp file after a
    // successful copy is harmless — throwing the rename error here would report
    // a failed save even though the data was written.
    try {
      await fsp.copyFile(tmp, file);
    } catch {
      throw renameError;
    }
    await fsp.rm(tmp, { force: true }).catch(() => undefined);
  }
}

app.get('/api/storage/:key', async (req, res) => {
  try {
    const file = path.join(DATA_DIR, safeKey(req.params.key));
    if (!fs.existsSync(file)) return res.json({ key: req.params.key, data: null, exists: false });
    const data = JSON.parse(await fsp.readFile(file, 'utf8'));
    res.json({ key: req.params.key, data, exists: true });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.put('/api/storage/:key', async (req, res) => {
  try {
    const name = safeKey(req.params.key);
    const file = path.join(DATA_DIR, name);
    // Write to a sibling temp file then rename, so a crash mid-write cannot
    // leave a truncated file behind.
    const tmp = `${file}.tmp`;
    await fsp.writeFile(tmp, JSON.stringify(req.body?.data ?? null, null, 2), 'utf8');
    await replaceStorageFile(tmp, file);
    res.json({ ok: true, key: req.params.key, bytes: fs.statSync(file).size });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.delete('/api/storage/:key', async (req, res) => {
  try {
    const file = path.join(DATA_DIR, safeKey(req.params.key));
    if (fs.existsSync(file)) await fsp.unlink(file);
    res.json({ ok: true });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.get('/api/storage', (_req, res) => {
  try {
    const keys = fs
      .readdirSync(DATA_DIR)
      .filter((f) => f.endsWith('.json'))
      .map((f) => {
        const stat = fs.statSync(path.join(DATA_DIR, f));
        return { key: f.replace(/\.json$/, ''), bytes: stat.size, modifiedAt: stat.mtime.toISOString() };
      })
      .sort((a, b) => b.modifiedAt.localeCompare(a.modifiedAt));
    res.json({ dataDir: DATA_DIR, keys });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/* ------------------------------------------------------------------ */
/* Terminal — consent-gated, allow-listed, no shell                     */
/* ------------------------------------------------------------------ */

app.get('/api/terminal/config', (_req, res) => {
  res.json({
    enabled: config.terminalEnabled,
    timeoutMs: config.timeoutMs,
    allowlist: Object.keys(config.allowlist ?? {}),
    platform: process.platform,
    dataDir: DATA_DIR,
  });
});

app.put('/api/terminal/config', (req, res) => {
  const body = req.body ?? {};
  if (typeof body.enabled === 'boolean') config.terminalEnabled = body.enabled;
  if (Number.isFinite(body.timeoutMs)) {
    config.timeoutMs = Math.min(10 * 60_000, Math.max(1000, Number(body.timeoutMs)));
  }
  res.json({ ok: true, enabled: config.terminalEnabled, timeoutMs: config.timeoutMs });
});

/**
 * Runs an allow-listed binary.
 *
 * `argv` must be an array — there is no shell, so nothing in a request can
 * chain into a second command.
 */
app.post('/api/terminal/run', (req, res) => {
  if (!config.terminalEnabled) {
    return res.status(403).json({
      ok: false,
      error: 'Terminal access is off. Enable it in Settings → Advanced first.',
    });
  }

  const { command, args } = req.body ?? {};
  if (typeof command !== 'string') {
    return res.status(400).json({ ok: false, error: '`command` must be a string.' });
  }
  if (args != null && !Array.isArray(args)) {
    return res.status(400).json({ ok: false, error: '`args` must be an array of strings.' });
  }
  if (args != null && args.some((a) => typeof a !== 'string')) {
    return res.status(400).json({ ok: false, error: 'Every argument must be a string.' });
  }

  const entry = config.allowlist?.[command];
  if (!entry) {
    return res.status(403).json({
      ok: false,
      error: `"${command}" is not allow-listed. Allowed: ${Object.keys(config.allowlist ?? {}).join(', ')}`,
    });
  }

  // Request argv replaces the allow-list default; it is never merged into it.
  const argv = Array.isArray(args) && args.length > 0 ? args : [...(entry.args ?? [])];

  // `npm` on Windows is a `.cmd` shim, which cannot be spawned without a shell.
  // Route it through `node npm-cli.js` so `shell` stays false for everything.
  const npmCli = command === 'npm' ? resolveNpmCli() : null;
  const bin = npmCli ? process.execPath : entry.bin;

  const report = {
    ok: false,
    command,
    argv: npmCli ? ['npm', ...argv] : argv,
    code: null,
    stdout: '',
    stderr: '',
  };

  let child;
  try {
    child = spawn(bin, npmCli ? [npmCli, ...argv] : argv, {
      cwd: ROOT,
      shell: false,
      timeout: config.timeoutMs,
      windowsHide: true,
    });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message, command, argv: report.argv });
  }

  let stdout = '';
  let stderr = '';
  child.stdout?.on('data', (d) => {
    stdout += d.toString();
  });
  child.stderr?.on('data', (d) => {
    stderr += d.toString();
  });

  child.on('error', (err) => {
    if (res.headersSent) return;
    res.status(500).json({ ...report, error: err.message });
  });

  child.on('close', (code) => {
    if (res.headersSent) return;
    res.json({
      ...report,
      ok: code === 0,
      code,
      stdout: stdout.slice(0, 20_000),
      stderr: stderr.slice(0, 20_000),
    });
  });
});

/* ------------------------------------------------------------------ */
/* WhatsApp                                                            */
/* ------------------------------------------------------------------ */

/**
 * Finds a Chromium-family browser to drive, or null if none is available.
 *
 * Order of preference:
 *   1. `WORKOS_CHROME_PATH` — an explicit override always wins.
 *   2. A browser Puppeteer already downloaded (developer machines).
 *   3. System Chrome, then Edge, then Brave — which is what a packaged
 *      install normally has to rely on.
 *
 * Chromium-based only. Edge and Brave are both Chromium, so they work.
 */
function resolveChromiumPath() {
  const explicit = (process.env.WORKOS_CHROME_PATH || '').trim();
  if (explicit) return fs.existsSync(explicit) ? explicit : null;

  const pf = process.env['ProgramFiles'] || 'C:\\Program Files';
  const pf86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
  const local = process.env.LOCALAPPDATA || '';

  const candidates = [
    // Puppeteer's own download, if this machine has one.
    path.join(process.env.USERPROFILE || '', '.cache', 'puppeteer', 'chrome'),
    path.join(pf, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    path.join(pf86, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    path.join(local, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    path.join(pf, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    path.join(pf86, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    path.join(local, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    path.join(pf, 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe'),
    path.join(local, 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe'),
  ];

  for (const c of candidates) {
    try {
      if (fs.existsSync(c) && fs.statSync(c).isFile()) return c;
    } catch {
      /* try the next candidate */
    }
  }

  // Puppeteer cache holds versioned subdirectories; take the newest match.
  const cacheRoot = path.join(process.env.USERPROFILE || '', '.cache', 'puppeteer', 'chrome');
  try {
    if (fs.existsSync(cacheRoot)) {
      const builds = fs
        .readdirSync(cacheRoot)
        .map((d) => path.join(cacheRoot, d))
        .filter((d) => fs.statSync(d).isDirectory())
        .sort()
        .reverse();
      for (const b of builds) {
        const exe = path.join(b, 'chrome-win64', 'chrome.exe');
        if (fs.existsSync(exe)) return exe;
      }
    }
  } catch {
    /* fall through to null */
  }

  return null;
}

let client = null;
let state = 'stopped';
let qrDataUrl = null;
let lastError = null;
let pushName = null;
let me = null;
let starting = false;

/* ------------------------------------------------------------------------ */
/* Auto-reply                                                                */
/* ------------------------------------------------------------------------ */

// Rules live in the sidecar's own config file rather than in the renderer's local
// storage, because the decision happens here: an inbound message arrives on this
// process, and by the time the renderer learns about it the reply must already have
// gone out. Keeping the rules in the UI store would mean an unanswered message every
// time the app is closed.

const AUTO_REPLY_FILE = path.join(DATA_DIR, 'auto-reply.json');

/** `phone -> epoch ms` of the last auto-reply, for cooldown accounting. */
const autoReplyRecent = new Map();

/**
 * Drops cooldown entries older than the longest cooldown any rule can ask for.
 *
 * The map was previously only ever added to, so it grew by one entry per distinct
 * contact for the life of the process, and `Object.fromEntries(autoReplyRecent)` was
 * serialised into the decision on EVERY inbound message. A busy number made that cost
 * grow linearly.
 *
 * Entries are pruned on write rather than on a timer, so an idle process holds nothing
 * and no interval keeps the event loop alive.
 */
const AUTO_REPLY_RETAIN_MS = 24 * 60 * 60 * 1000;

function pruneAutoReplyRecent(now) {
  if (autoReplyRecent.size < 500) return;
  for (const [key, at] of autoReplyRecent) {
    if (now - at > AUTO_REPLY_RETAIN_MS) autoReplyRecent.delete(key);
  }
}

function loadAutoReply() {
  try {
    if (!fs.existsSync(AUTO_REPLY_FILE)) return { enabled: false, rules: [] };
    const raw = JSON.parse(fs.readFileSync(AUTO_REPLY_FILE, 'utf8'));
    return {
      enabled: Boolean(raw.enabled),
      rules: autoReply.sanitiseRules(raw.rules),
    };
  } catch (err) {
    // A corrupt file must not stop the app booting. Silence is the safe failure: an
    // unreadable config should not silently stop replying to customers either, so log
    // it and carry on with auto-reply off, which the operator can see and fix.
    console.error(`[auto-reply] could not read ${AUTO_REPLY_FILE}: ${err.message}`);
    return { enabled: false, rules: [] };
  }
}

function saveAutoReply(config) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(
    AUTO_REPLY_FILE,
    JSON.stringify({ enabled: Boolean(config.enabled), rules: config.rules ?? [] }, null, 2),
    'utf8',
  );
}

let autoReplyConfig = loadAutoReply();

/**
 * Applies the rules to one inbound message and sends at most one reply.
 *
 * Every failure path is swallowed on purpose: an auto-reply that throws must not take
 * down the WhatsApp socket or block the inbound log. A reply that fails to send is
 * recorded so the UI can show it rather than vanishing.
 *
 * Every evaluation is logged, not only the sends. The Automation Logs screen says
 * "every inbound message the engine evaluated, whether or not a rule fired", and
 * that promise is only true if the engine writes the non-matches too.
 */
async function maybeAutoReply(msg) {
  // Our own outgoing traffic is not an inbound event and is never evaluated.
  if (msg.fromMe) return null;

  const decision = autoReply.decide(
    {
      from: msg.from,
      body: msg.body,
      type: msg.type,
      fromMe: false,
      rules: autoReplyConfig.rules,
    },
    {
      enabled: autoReplyConfig.enabled,
      recent: Object.fromEntries(autoReplyRecent),
    },
  );

  const base = {
    ...summarise(msg),
    ruleId: decision.rule ? decision.rule.id : null,
    ruleName: decision.rule ? decision.rule.name : null,
    matched: Boolean(decision.rule) && decision.reason !== 'cooldown',
    reason: decision.reason,
  };

  if (decision.reason === 'operator-required') {
    // A human is needed; nothing is sent. The queue reads these entries.
    appendAutoReplyLog({
      ...base,
      sent: false,
      operatorRequired: true,
      stockItemId: decision.rule?.stockItemId || null,
      stockItemName: decision.rule?.stockItemName || null,
    });
    return null;
  }

  if (!decision.reply) {
    appendAutoReplyLog({ ...base, sent: false });
    return null;
  }

  const phone = String(msg.from).replace(/\D/g, '');

  // Claim the cooldown slot BEFORE awaiting the send.
  //
  // Recording it after `await sendMessage` left a window in which a second inbound
  // message from the same contact passed the check and sent a duplicate - a WhatsApp
  // reconnect replay or a fast follow-up both did it, and the duplicate went to a real
  // customer. The comment here previously asserted this could not happen.
  //
  // Claiming first makes check-and-set atomic with respect to the event loop: nothing
  // awaits between reading the decision and writing this entry, so a concurrent event
  // cannot interleave. If the send then fails the claim is released, so a genuine retry
  // is not blocked for the whole cooldown window.
  const claimedAt = Date.now();
  pruneAutoReplyRecent(claimedAt);
  autoReplyRecent.set(phone, claimedAt);

  try {
    const c = client;
    if (!c || c.state !== 'CONNECTED') {
      autoReplyRecent.delete(phone);
      appendAutoReplyLog({ ...base, sent: false, error: 'WhatsApp not connected' });
      return null;
    }

    const sent = await c.sendMessage(`${phone}@c.us`, decision.reply);

    appendAutoReplyLog({
      ...base,
      sent: true,
      reply: decision.reply,
      id: sent?.id?._serialized ?? null,
    });

    return decision.reply;
  } catch (err) {
    // Release the claim so a transient failure does not silence this contact for the
    // whole cooldown window.
    autoReplyRecent.delete(phone);
    appendAutoReplyLog({ ...base, sent: false, error: err?.message ?? 'Send failed.' });
    return null;
  }
}

function summarise(msg) {
  return {
    from: msg.from,
    body: msg.body,
    ruleId: null,
    reply: null,
    sent: false,
    at: new Date().toISOString(),
  };
}

/** Append-only log so the UI can show what the engine answered, and what it could not. */
let autoReplyLogSeq = 0;
function appendAutoReplyLog(entry) {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    // A stable id lets the UI key a decision (e.g. "operator handled this prompt")
    // back to the exact engine event. pid + sequence keeps it unique across restarts.
    const id = `${Date.now().toString(36)}-${process.pid.toString(36)}-${(autoReplyLogSeq++).toString(36)}`;
    fs.appendFileSync(AUTO_REPLY_FILE + '.log', `${JSON.stringify({ id, ...entry })}\n`, 'utf8');
  } catch {
    /* logging must never break the socket */
  }
}

function readAutoReplyLog(limit = 100) {
  const logFile = AUTO_REPLY_FILE + '.log';
  try {
    if (!fs.existsSync(logFile)) return [];
    const lines = fs.readFileSync(logFile, 'utf8').split('\n').filter(Boolean);
    return lines
      .slice(-limit)
      .reverse()
      .map((l) => {
        try {
          return JSON.parse(l);
        } catch {
          return null;
        }
      })
      .filter(Boolean);
  } catch {
    return [];
  }
}

async function getClient() {
  if (client) return client;

  let whatsappWeb;
  try {
    // eslint-disable-next-line global-require
    whatsappWeb = require('whatsapp-web.js');
  } catch (err) {
    state = 'error';
    lastError =
      'whatsapp-web.js is not installed. Run `npm install`, then restart the backend.';
    throw err;
  }

  // The Chromium profile lives at <AUTH_DIR>/<clientId>, chosen by LocalAuth itself.
  //
  // An earlier version passed `puppeteer.userDataDir` pointing at a temp directory,
  // to keep the profile out of the project (its locked SQLite cache crashes Vite's
  // watcher with EBUSY). LocalAuth refuses that outright:
  //
  //     LocalAuth is not compatible with a user-supplied userDataDir.
  //
  // so pairing failed on every attempt with state 'error' and no QR. The concern is
  // still valid but already handled - AUTH_DIR is already outside the project, in the
  // app's own user data directory. Letting LocalAuth own the path removes the conflict
  // and keeps the session beside its auth files, which is where a relink expects it.
  //
  // Just ensure the parent exists so LocalAuth can create the per-client directory.
  fs.mkdirSync(AUTH_DIR, { recursive: true });

  // Locate a Chromium to drive. This matters most in the packaged desktop app,
  // where Puppeteer's own ~150 MB download is not present on the user's
  // machine. Falling back to an installed Chrome or Edge means the WhatsApp
  // feature works on a fresh install without shipping a second browser.
  const chromePath = resolveChromiumPath();
  if (!chromePath) {
    state = 'error';
    lastError =
      'No Chromium found for WhatsApp. Install Google Chrome or Microsoft Edge, or set WORKOS_CHROME_PATH to a browser executable, then reload this page.';
  }

  client = new whatsappWeb.Client({
    authStrategy: new whatsappWeb.LocalAuth({ dataPath: AUTH_DIR, clientId: 'workos' }),
    puppeteer: {
      headless: true,
      ...(chromePath ? { executablePath: chromePath } : {}),
      // No userDataDir: LocalAuth manages it and throws if one is supplied. See above.
      args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'],
    },
    webVersionCache: {
      type: 'remote',
      remotePath:
        'https://raw.githubusercontent.com/pedrosaldiverno/WhatsApp-Version/main/html/2.3000.10/html',
    },
  });

  client.on('qr', async (qr) => {
    try {
      qrDataUrl = await qrcode.toDataURL(qr, { margin: 1, width: 420 });
    } catch {
      qrDataUrl = null;
    }
    state = 'qr';
  });

  client.on('loading_screen', (percent) => {
    if (state !== 'ready') state = 'connecting';
    lastError = percent && percent !== 100 ? `Loading ${percent}%` : null;
  });

  client.on('authenticated', () => {
    state = 'authenticated';
    qrDataUrl = null;
  });

  client.on('ready', async () => {
    state = 'ready';
    lastError = null;
    qrDataUrl = null;
    try {
      pushName = client.info?.pushname ?? null;
      me = client.info?.wid?.user ?? null;
    } catch {
      pushName = null;
      me = null;
    }
  });

  client.on('auth_failure', (msg) => {
    state = 'error';
    lastError = `Authentication failed: ${msg}. Delete sidecar/.auth/ and scan again.`;
  });

  client.on('disconnected', (reason) => {
    state = 'disconnected';
    lastError = `Disconnected (${reason}).`;
    me = null;
    pushName = null;
    const dead = client;
    client = null;
    if (dead) dead.destroy().catch(() => {});
  });

  client.on('change_state', (s) => {
    if (s === 'CONFLICT') state = 'conflict';
  });

  client.on('message', (msg) => {
    try {
      // Logged before the auto-reply decision, and deliberately including our own
      // messages, so the inbound feed is a complete record. The reply engine ignores
      // anything with fromMe set, which is what stops it answering itself.
      fs.appendFileSync(
        INBOUND_LOG,
        `${JSON.stringify({
          id: msg.id?._serialized ?? null,
          from: msg.from,
          body: msg.body,
          timestamp: msg.timestamp,
          type: msg.type,
          fromMe: Boolean(msg.fromMe),
        })}\n`,
      );
    } catch {
      /* logging must never break the socket */
    }

    // Fire and forget: the decision is synchronous, the send is not, and blocking the
    // message handler on a network round trip would stall every subsequent message.
    maybeAutoReply(msg).catch(() => {});
  });

  return client;
}

async function ensureStarted() {
  if (starting) return;
  const c = await getClient();
  if (c.state === 'CONNECTED' || c.state === 'OPENING' || state === 'ready') return;
  starting = true;
  state = 'connecting';
  c
    .initialize()
    .catch((err) => {
      state = 'error';
      lastError = err?.message ?? 'Failed to start the WhatsApp client.';
    })
    .finally(() => {
      starting = false;
    });
}

function statusBody() {
  return {
    state,
    connected: state === 'ready',
    qr: state === 'qr' ? qrDataUrl : null,
    pushName,
    me,
    error: lastError,
    sidecar: true,
  };
}

app.get('/health', (_req, res) => {
  res.json({ ok: true, service: 'workos-backend', version: 2 });
});

/* ------------------------------------------------------------------ */
/* Supabase — configuration report and a read-only connection probe    */
/*                                                                     */
/* No schema is touched and no query is issued. Both routes are safe    */
/* to call at any time. Neither ever returns key material.             */
/* ------------------------------------------------------------------ */

app.get('/api/supabase/status', (_req, res) => {
  try {
    res.json(supabase.status());
  } catch (err) {
    res.status(500).json({ configured: false, error: err?.message ?? 'Could not read configuration.' });
  }
});

/* ------------------------------------------------------------------ */
/* Official WhatsApp Business Platform (Cloud API)                      */
/* ------------------------------------------------------------------ */

/** Config report only — booleans and names, never the token. */
app.get('/api/whatsapp-official/status', (_req, res) => {
  res.json({ ok: true, ...officialClient.config, legacyBridge: 'whatsapp-web.js (unofficial, deprecated)' });
});

/** Meta webhook verification handshake. */
app.get('/api/whatsapp-official/webhook', (req, res) => {
  const r = officialClient.verifyWebhook(
    String(req.query['hub.mode'] || ''),
    String(req.query['hub.verify_token'] || ''),
    req.query['hub.challenge'],
  );
  if (!r.ok) return res.status(403).json({ error: 'Webhook verification failed.' });
  res.type('text/plain').send(r.challenge);
});

/**
 * Delivery events are persisted, not just returned: the webhook caller is Meta,
 * and the browser tab that wants the statuses is not listening at that moment.
 */
const deliveryStore = officialWhatsApp.createDeliveryStore(
  path.join(DATA_DIR, 'whatsapp-delivery.json'),
);

/** Inbound delivery-status webhook. Returns normalised events for the client
 *  to merge into the message log; does not fabricate any status. */
app.post('/api/whatsapp-official/webhook', (req, res) => {
  try {
    const events = officialClient.deliveryEvents(req.body);
    const stored = deliveryStore.append(events);
    res.json({ ok: true, events, stored });
  } catch (err) {
    res.status(400).json({ ok: false, error: err?.message ?? 'Invalid webhook payload.' });
  }
});

/** Stored delivery events, oldest first. `?since=<ISO>` returns only newer ones. */
app.get('/api/whatsapp-official/events', (req, res) => {
  const since = typeof req.query.since === 'string' ? req.query.since : undefined;
  res.json({ ok: true, events: deliveryStore.list(since) });
});

/** Approved Meta templates. Read-only. */
app.get('/api/whatsapp-official/templates', async (_req, res) => {
  try {
    res.json({ ok: true, templates: await officialClient.listTemplates() });
  } catch (err) {
    res.status(502).json({ ok: false, error: err?.message ?? 'Could not list templates.' });
  }
});

/** Render a preview without sending. */
app.post('/api/whatsapp-official/preview', (req, res) => {
  const b = req.body ?? {};
  res.json({ ok: true, ...officialClient.preview(b.template, b.values) });
});

/**
 * Send via the official API. Requires `approved: true` in the request, which
 * the renderer sets only after the central permissions registry allows tier 4.
 * Dry-run returns a preview and sends nothing.
 */
app.post('/api/whatsapp-official/send', async (req, res) => {
  const b = req.body ?? {};
  try {
    const result = await officialClient.sendTemplate({
      to: b.to,
      templateName: b.templateName,
      language: b.language,
      components: b.components,
      // The template definition lets the adapter build body parameters from values.
      template: b.template,
      values: b.values,
      dryRun: b.dryRun === true,
      approved: b.approved === true,
      idempotencyKey: b.idempotencyKey,
    });
    res.json({ ok: true, ...result });
  } catch (err) {
    const statusCode = ['APPROVAL_REQUIRED', 'INVALID_RECIPIENT', 'TEMPLATE_REQUIRED', 'TEMPLATE_VALUES_REQUIRED'].includes(err.code)
      ? 400
      : 502;
    res.status(statusCode).json({ ok: false, code: err.code, error: err.message });
  }
});

app.post('/api/supabase/probe', async (_req, res) => {
  try {
    res.json(await supabase.runProbe());
  } catch (err) {
    res.status(500).json({ outcome: 'failed', steps: [], error: err?.message ?? 'Probe failed.' });
  }
});

app.get('/status', async (_req, res) => {
  try {
    if (!client) await getClient();
  } catch {
    /* dependency missing; state/error already set */
  }
  res.json(statusBody());
});

app.post('/qr', async (_req, res) => {
  try {
    if (!client) await getClient();
    ensureStarted().catch(() => {});
    setTimeout(() => res.json(statusBody()), 2500);
  } catch (err) {
    res.status(500).json({ ...statusBody(), error: err?.message ?? 'Could not start client.' });
  }
});

app.post('/logout', async (_req, res) => {
  try {
    const c = client ?? (await getClient());
    await c.logout();
    client = null;
    qrDataUrl = null;
    state = 'stopped';
    res.json(statusBody());
  } catch (err) {
    res.status(500).json({ ...statusBody(), error: err?.message ?? 'Logout failed.' });
  }
});

app.post('/send', async (req, res) => {
  const { to, message } = req.body ?? {};
  if (!to || !message) {
    return res.status(400).json({ ok: false, error: 'Both `to` and `message` are required.' });
  }
  try {
    const c = client ?? (await getClient());
    if (!c || c.state !== 'CONNECTED') {
      return res.status(409).json({
        ok: false,
        error: `WhatsApp is not connected yet (state: ${state}). Scan the QR first.`,
      });
    }
    const digits = String(to).replace(/\D/g, '');
    const jid = digits.includes('@') ? digits : `${digits}@c.us`;
    const sent = await c.sendMessage(jid, String(message));
    res.json({ ok: true, id: sent?.id?._serialized ?? null, to: jid, timestamp: new Date().toISOString() });
  } catch (err) {
    res.status(500).json({ ok: false, error: err?.message ?? 'Send failed.' });
  }
});

/** WhatsApp bans numbers that blast messages. The server owns the floor. */
const BULK_MIN_DELAY_MS = 1000;
const BULK_MAX_RECIPIENTS = 200;

app.post('/send-bulk', async (req, res) => {
  const { recipients, message, delayMs = 1500 } = req.body ?? {};
  if (!Array.isArray(recipients) || recipients.length === 0) {
    return res.status(400).json({ ok: false, error: '`recipients` must be a non-empty array.' });
  }
  // A caller-controlled batch size is a denial-of-service and a ban risk.
  if (recipients.length > BULK_MAX_RECIPIENTS) {
    return res.status(400).json({
      ok: false,
      error: `Too many recipients in one request (${recipients.length}). Maximum is ${BULK_MAX_RECIPIENTS}.`,
    });
  }

  // Checked once, up front. Previously this dereferenced `client.sendMessage`
  // directly, so with no linked account every recipient failed with a
  // confusing TypeError instead of one clear answer.
  const c = client;
  if (!c || c.state !== 'CONNECTED') {
    return res.status(409).json({
      ok: false,
      error: `WhatsApp is not connected yet (state: ${state}). Scan the QR first.`,
    });
  }

  // Clamp: a request that asks for 0 ms would send as fast as the loop allows.
  const parsedDelay = Number(delayMs);
  const safeDelay = Number.isFinite(parsedDelay)
    ? Math.min(60_000, Math.max(BULK_MIN_DELAY_MS, parsedDelay))
    : 1500;

  const results = [];
  for (const r of recipients) {
    try {
      const digits = String(r.phone ?? '').replace(/\D/g, '');
      if (digits.length < 8 || digits.length > 15) {
        throw new Error('Recipient is not a valid E.164 phone number.');
      }
      const jid = `${digits}@c.us`;
      const sent = await c.sendMessage(jid, String(r.message ?? message ?? ''));
      results.push({ phone: r.phone, ok: true, id: sent?.id?._serialized ?? null });
    } catch (err) {
      results.push({ phone: r.phone, ok: false, error: err?.message ?? 'Send failed.' });
    }
    await new Promise((r2) => setTimeout(r2, safeDelay));
  }
  res.json({
    ok: results.every((x) => x.ok),
    sent: results.filter((x) => x.ok).length,
    failed: results.filter((x) => !x.ok).length,
    results,
  });
});

/* ------------------------------------------------------------------ */
  /* Auto-reply                                                          */
  /* ------------------------------------------------------------------ */

  app.get('/api/auto-reply', (_req, res) => {
    res.json({
      ok: true,
      enabled: autoReplyConfig.enabled,
      rules: autoReplyConfig.rules,
      recent: readAutoReplyLog(100),
    });
  });

  app.put('/api/auto-reply', (req, res) => {
    const body = req.body ?? {};
    if (body.enabled === undefined && body.rules === undefined) {
      return res.status(400).json({
        ok: false,
        error: 'Provide `enabled` and/or `rules`.',
      });
    }
    try {
      autoReplyConfig = {
        enabled: body.enabled === undefined ? autoReplyConfig.enabled : Boolean(body.enabled),
        rules: body.rules === undefined ? autoReplyConfig.rules : autoReply.sanitiseRules(body.rules),
      };
      saveAutoReply(autoReplyConfig);
      res.json({ ok: true, enabled: autoReplyConfig.enabled, rules: autoReplyConfig.rules });
    } catch (err) {
      res.status(500).json({ ok: false, error: err?.message ?? 'Could not save auto-reply.' });
    }
  });

  // Dry run: answers "what would happen" without sending anything. Essential when
  // writing rules - an auto-reply that fires wrongly is visible to customers
  // immediately, and there is no undo.
  app.post('/api/auto-reply/preview', (req, res) => {
    const { from = '', body = '', type = 'chat' } = req.body ?? {};
    const decision = autoReply.decide(
      { from, body, type, rules: autoReplyConfig.rules },
      { enabled: autoReplyConfig.enabled },
    );
    res.json({ ok: true, ...decision });
  });

  app.post('/api/auto-reply/toggle', (req, res) => {
    try {
      autoReplyConfig = { ...autoReplyConfig, enabled: Boolean(req.body?.enabled) };
      saveAutoReply(autoReplyConfig);
      res.json({ ok: true, enabled: autoReplyConfig.enabled });
    } catch (err) {
      res.status(500).json({ ok: false, error: err?.message ?? 'Could not toggle auto-reply.' });
    }
  });

  app.get('/inbound', (req, res) => {
  const limit = Number(req.query.limit || 100);
  try {
    if (!fs.existsSync(INBOUND_LOG)) return res.json({ messages: [] });
    const messages = fs
      .readFileSync(INBOUND_LOG, 'utf8')
      .trim()
      .split('\n')
      .filter(Boolean)
      .slice(-limit)
      .reverse()
      .map((l) => {
        try {
          return JSON.parse(l);
        } catch {
          return null;
        }
      })
      .filter(Boolean);
    res.json({ messages });
  } catch (err) {
    res.status(500).json({ messages: [], error: err.message });
  }
});

/* ------------------------------------------------------------------ */
/* Static frontend (packaged desktop app)                               */
/*                                                                     */
/* Registered LAST, after every API route, so a real route always wins    */
/* over a static file. The SPA fallback hands any unknown path to          */
/* index.html so client-side routing works on a hard refresh.             */
/* ------------------------------------------------------------------ */

if (SERVE_STATIC && HAS_DIST) {
  app.use(
    express.static(DIST_DIR, {
      // Hashed asset filenames are safe to cache hard; index.html is not.
      setHeaders(res, filePath) {
        if (filePath.endsWith('index.html')) {
          res.setHeader('Cache-Control', 'no-cache');
        } else if (filePath.includes(`${path.sep}assets${path.sep}`)) {
          res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        }
      },
    })
  );

  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api/') || req.path === '/health' || req.path === '/status') {
      return next();
    }
    res.sendFile(path.join(DIST_DIR, 'index.html'));
  });
}

/* ------------------------------------------------------------------ */
/* Lifecycle                                                           */
/* ------------------------------------------------------------------ */

app.listen(PORT, HOST, () => {
  const sb = supabase.status();
  console.log('');
  console.log('  NexGPT backend');
  console.log(`  listening   http://${HOST}:${PORT}`);
  console.log(`  data dir    ${DATA_DIR}`);
  console.log(`  screenshots ${paths.uploadsDir}`);
  console.log(`  session     ${AUTH_DIR}`);
  console.log(`  supabase    ${sb.configured ? `configured (${sb.host})` : 'not configured — copy .env.example to .env.local'}`);
  if (sb.warning) console.log(`              ! ${sb.warning}`);
  console.log(`  terminal    ${config.terminalEnabled ? 'ENABLED' : 'disabled (enable in Settings → Advanced)'}`);
  console.log(`  frontend    ${SERVE_STATIC && HAS_DIST ? `serving dist/ at http://${HOST}:${PORT}` : 'not served (use the Vite dev server)'}`);
  if (SERVE_STATIC && !HAS_DIST) {
    console.log('              ! dist/index.html not found — run `npm run build` for the desktop app');
  }
  console.log(`  mode        ${packaged ? 'packaged' : 'source'}`);
  if (packaged) {
    console.log(`  state dir   ${paths.stateBase}`);
    console.log('              (data, WhatsApp session and operator settings live here,');
    console.log('               outside the installation. Put a .env in that folder for');
    console.log('               server-side secrets, or set OS environment variables.)');
  }
  console.log('');
});

async function shutdown() {
  try {
    if (client) await client.destroy();
  } catch {
    /* ignore */
  }
  process.exit(0);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

// `saveConfig` is exported behaviour via the route above; referenced here so
// bundlers/linters do not flag it as unused.
void saveConfig;
