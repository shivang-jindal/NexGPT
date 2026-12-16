/**
 * Official WhatsApp Business Platform (Cloud API) adapter.
 *
 * This uses Meta's supported Graph API — NOT whatsapp-web.js. The old bridge in
 * server.cjs automates a WhatsApp Web session, which is an unofficial client
 * and is explicitly not used for any new sending path. Nothing here bypasses
 * a platform restriction: messages are template-based, consent is checked by
 * the caller, and Meta controls template approval and delivery.
 *
 * Server-side only. The access token is read from process.env under a NON-VITE_
 * name and is never returned by any endpoint or written to disk.
 *
 * ## Configuration (server env, never VITE_)
 *   WA_ACCESS_TOKEN          — Meta system user / app token
 *   WA_PHONE_NUMBER_ID       — sending phone number id
 *   WA_BUSINESS_ACCOUNT_ID   — for template listing
 *   WA_WEBHOOK_VERIFY_TOKEN  — chosen by the operator, for the handshake
 *   WA_API_VERSION           — defaults to v20.0
 *
 * All send endpoints require `approved: true`, mirroring tier 4 of the central
 * permissions registry. The TS layer calls checkAction before invoking these.
 */
'use strict';

const DEFAULT_VERSION = 'v20.0';
const MIN_SEND_INTERVAL_MS = 1000;
const IDEMPOTENCY_TTL_MS = 24 * 60 * 60 * 1000;

function configFromEnv(env) {
  return {
    token: String(env.WA_ACCESS_TOKEN || ''),
    phoneId: String(env.WA_PHONE_NUMBER_ID || ''),
    businessId: String(env.WA_BUSINESS_ACCOUNT_ID || ''),
    verifyToken: String(env.WA_WEBHOOK_VERIFY_TOKEN || ''),
    version: String(env.WA_API_VERSION || DEFAULT_VERSION),
  };
}

function status(cfg, names) {
  const missing = names.filter((n) => !cfg[n]);
  return {
    configured: missing.length === 0,
    missing,
    version: cfg.version,
    // Booleans only — never echo the token.
    tokenPresent: Boolean(cfg.token),
  };
}

function apiUrl(cfg, path) {
  return `https://graph.facebook.com/${cfg.version}/${path}`;
}

/**
 * Creates a client. `fetchImpl` is injectable so the adapter can be tested
 * without network access; production uses globalThis.fetch.
 */
function createClient(env, fetchImpl, options = {}) {
  const cfg = configFromEnv(env);
  const fetcher = fetchImpl || ((url, init) => globalThis.fetch(url, init));
  const fs = options.fs || require('node:fs');
  const stateFile = options.stateFile || String(env.WA_IDEMPOTENCY_FILE || '');

  // Idempotency must outlive a sidecar restart. An in-memory Map alone loses
  // the record on restart, so a retry inside the 24h window would send a
  // SECOND real message — exactly what the key is meant to prevent. The file
  // is written atomically (temp + rename) and failures degrade to in-memory
  // only rather than blocking a send.
  const recent = new Map(); // key -> { at, result }
  if (stateFile) {
    try {
      const raw = fs.readFileSync(stateFile, 'utf8');
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        for (const [k, v] of Object.entries(parsed)) {
          if (v && Number.isFinite(v.at)) recent.set(k, v);
        }
      }
    } catch {
      /* no state yet, or unreadable — start empty */
    }
  }

  function persist() {
    if (!stateFile) return;
    try {
      const tmp = `${stateFile}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(Object.fromEntries(recent)), 'utf8');
      try {
        fs.renameSync(tmp, stateFile);
      } catch {
        // Some Windows filesystems reject rename over an existing file.
        fs.copyFileSync(tmp, stateFile);
        fs.rmSync(tmp, { force: true });
      }
    } catch {
      /* a persistence failure must not block a legitimate send */
    }
  }

  let lastSendAt = 0;

  function prune(now) {
    let changed = false;
    for (const [k, v] of recent) {
      if (now - v.at > IDEMPOTENCY_TTL_MS) {
        recent.delete(k);
        changed = true;
      }
    }
    if (changed) persist();
  }

  async function graph(path, init = {}) {
    if (!cfg.token) throw new Error('WhatsApp Business Platform is not configured (no access token).');
    const url = apiUrl(cfg, path);
    const res = await fetcher(url, {
      ...init,
      headers: {
        Authorization: `Bearer ${cfg.token}`,
        'Content-Type': 'application/json',
        ...(init.headers || {}),
      },
    });
    const text = await res.text();
    let body;
    try { body = text ? JSON.parse(text) : {}; } catch { body = { raw: text.slice(0, 500) }; }
    if (!res.ok) {
      const message = (body && body.error && body.error.message) || `Graph API returned HTTP ${res.status}`;
      const err = new Error(message);
      err.status = res.status;
      err.code = body && body.error && body.error.code;
      throw err;
    }
    return body;
  }

  /** Meta's webhook verification handshake. Never accepts a wrong token. */
  function verifyWebhook(mode, token, challenge) {
    if (mode === 'subscribe' && cfg.verifyToken && token === cfg.verifyToken) {
      return { ok: true, challenge: String(challenge || '') };
    }
    return { ok: false, challenge: null };
  }

  /** List approved templates. Read-only; requires a business account id. */
  async function listTemplates() {
    if (!cfg.businessId) throw new Error('WA_BUSINESS_ACCOUNT_ID is not configured.');
    const body = await graph(`${cfg.businessId}/message_templates`, { method: 'GET' });
    return (body.data || []).map((t) => ({
      id: t.id,
      name: t.name,
      language: t.language,
      status: t.status,
      category: t.category,
      components: Array.isArray(t.components) ? t.components : [],
    }));
  }

  /** Placeholders in the template body that have no non-empty supplied value. */
  function missingValues(template, values) {
    const missing = new Set();
    for (const c of (template && template.components) || []) {
      if (c.type !== 'BODY' || typeof c.text !== 'string') continue;
      for (const m of c.text.matchAll(/\{\{(\d+)\}\}/g)) {
        const v = values && values[m[1]];
        if (v === undefined || String(v).trim() === '') missing.add(m[1]);
      }
    }
    return [...missing].sort((a, b) => Number(a) - Number(b));
  }

  /**
   * Meta send-payload components derived from the template definition.
   *
   * The compose screen collected values but they were only ever used for the
   * dry-run preview: a real send went out with no parameters at all, so Meta
   * either rejected it or the customer received the template with empty slots.
   * `type: 'body'` is lowercase here because that is what the send API expects,
   * even though the template definition uses `BODY`.
   */
  function componentsFor(template, values) {
    const out = [];
    for (const c of (template && template.components) || []) {
      if (c.type !== 'BODY' || typeof c.text !== 'string') continue;
      const parameters = [...c.text.matchAll(/\{\{(\d+)\}\}/g)].map((m) => ({
        type: 'text',
        text: String(values && values[m[1]] !== undefined ? values[m[1]] : ''),
      }));
      if (parameters.length) out.push({ type: 'body', parameters });
    }
    return out;
  }

  /**
   * Build a preview of a template message without sending it. Uses only real
   * template components and caller-supplied values — no invented content.
   */
  function preview(template, values) {
    if (!template || !Array.isArray(template.components)) return { parts: [], text: '' };
    const parts = [];
    for (const c of template.components) {
      if (c.type !== 'BODY') continue;
      // Template-definition shape: BODY.text contains {{1}} placeholders.
      if (typeof c.text === 'string') {
        let text = c.text;
        for (const match of text.matchAll(/\{\{(\d+)\}\}/g)) {
          const value = values && values[match[1]];
          text = text.replace(match[0], value === undefined ? match[0] : String(value));
        }
        parts.push(text);
        continue;
      }
      // Send-payload shape (dry-run of a prepared message): parameters carry
      // the concrete values. Show only those values — never invent template text.
      if (Array.isArray(c.parameters)) {
        for (const p of c.parameters) {
          if (p && p.text !== undefined && p.text !== null) parts.push(String(p.text));
        }
      }
    }
    return { parts, text: parts.join('\n') };
  }

  /**
   * Send an approved template message.
   *
   * Guards, in order:
   *   1. explicit approval (tier 4)
   *   2. configured credentials
   *   3. dry-run (returns a preview, sends nothing)
   *   4. idempotency — a repeated key returns the original result
   *   5. rate limit — enforces MIN_SEND_INTERVAL_MS server-side
   *
   * The caller MUST check consent; this adapter cannot see the contact store.
   * It refuses sends to non-E.164 numbers as a basic sanity check.
   */
  async function sendTemplate(input) {
    if (input.approved !== true) {
      const err = new Error('Sending requires explicit approval (tier 4 action).');
      err.code = 'APPROVAL_REQUIRED';
      throw err;
    }
    if (!cfg.phoneId) throw new Error('WA_PHONE_NUMBER_ID is not configured.');
    const to = String(input.to || '').replace(/\D/g, '');
    if (to.length < 8 || to.length > 15) {
      const err = new Error('Recipient is not a valid E.164 phone number.');
      err.code = 'INVALID_RECIPIENT';
      throw err;
    }
    const templateName = String(input.templateName || '');
    if (!templateName) {
      const err = new Error('A template name is required — free-form sends are not supported by the Business Platform.');
      err.code = 'TEMPLATE_REQUIRED';
      throw err;
    }

    // Components come from the template definition plus the operator's values.
    // Refuse rather than send a template with empty placeholders: Meta accepts
    // the request in some cases and the customer receives "Hi , your order ".
    const components =
      input.components ??
      (input.template ? componentsFor(input.template, input.values) : undefined);
    if (input.template) {
      const missing = missingValues(input.template, input.values);
      if (missing.length) {
        const err = new Error(
          `Template placeholders have no value: ${missing.join(', ')}. Fill them in before sending.`,
        );
        err.code = 'TEMPLATE_VALUES_REQUIRED';
        throw err;
      }
    }

    const key = String(input.idempotencyKey || `${to}:${templateName}:${JSON.stringify(components ?? [])}`);
    const now = Date.now();
    prune(now);
    if (recent.has(key)) return { ...recent.get(key).result, idempotent: true };

    const payload = {
      messaging_product: 'whatsapp',
      to,
      type: 'template',
      template: {
        name: templateName,
        language: { code: String(input.language || 'en') },
        ...(components && components.length ? { components } : {}),
      },
    };

    if (input.dryRun === true) {
      return { ok: true, dryRun: true, preview: preview(input.template ?? { components: components || [] }, input.values), payload };
    }

    const wait = MIN_SEND_INTERVAL_MS - (now - lastSendAt);
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    lastSendAt = Date.now();

    const body = await graph(`${cfg.phoneId}/messages`, {
      method: 'POST',
      headers: { 'Idempotency-Key': key },
      body: JSON.stringify(payload),
    });
    const result = {
      ok: true,
      messageId: (body.messages && body.messages[0] && body.messages[0].id) || null,
      to,
      status: 'sent',
    };
    recent.set(key, { at: Date.now(), result });
    persist();
    return result;
  }

  /**
   * Normalise a Meta webhook payload into delivery-status events.
   *
   * Meta's documented shape puts statuses directly on the change value:
   *
   *   entry[].changes[].value.statuses[] = { id, status, timestamp, recipient_id }
   *
   * The first version of this parser looked for `value.messages[].statuses` with
   * `message.type === 'status'`, which does not exist in any real payload. Its test
   * used that same invented shape, so it passed while the feature could never fire
   * on live traffic. Only documented fields are read now, and the test uses a real
   * captured shape.
   */
  function deliveryEvents(payload) {
    const events = [];
    for (const entry of (payload && payload.entry) || []) {
      for (const change of entry.changes || []) {
        if (change.field !== 'messages') continue;
        for (const s of (change.value && change.value.statuses) || []) {
          if (!s || !s.id || !s.status) continue;
          events.push({
            messageId: s.id,
            status: s.status,
            at: s.timestamp,
            recipient: s.recipient_id,
          });
        }
      }
    }
    return events;
  }

  return { config: status(cfg, ['token', 'phoneId', 'businessId', 'verifyToken']), verifyWebhook, listTemplates, preview, sendTemplate, deliveryEvents };
}

/**
 * Bounded, on-disk record of webhook delivery events.
 *
 * The webhook handler used to return the parsed events to the caller and forget
 * them: the client is a browser tab, so nothing was listening, and Meta's
 * delivered/read statuses were lost. They are appended here and read back on
 * demand.
 *
 * Bounded on purpose: this is a status feed, not an audit log. The oldest events
 * are dropped past `limit` so an unattended sidecar cannot grow the file forever.
 * A corrupt or missing file reads as empty rather than throwing - losing delivery
 * statuses must never stop the app.
 */
function createDeliveryStore(file, limit = 500, fsImpl) {
  const fs = fsImpl || require('node:fs');

  function load() {
    try {
      const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
      return Array.isArray(parsed) ? parsed.filter((e) => e && e.messageId && e.status) : [];
    } catch {
      return [];
    }
  }

  function save(events) {
    try {
      const dir = require('node:path').dirname(file);
      fs.mkdirSync(dir, { recursive: true });
      const tmp = `${file}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(events.slice(-limit)), 'utf8');
      try {
        fs.renameSync(tmp, file);
      } catch {
        fs.copyFileSync(tmp, file);
        fs.rmSync(tmp, { force: true });
      }
      return true;
    } catch {
      return false;
    }
  }

  /** Append parsed events; returns the number stored. */
  function append(events) {
    if (!Array.isArray(events) || events.length === 0) return 0;
    const stamped = events.map((e) => ({ ...e, receivedAt: new Date().toISOString() }));
    save([...load(), ...stamped]);
    return stamped.length;
  }

  /** All events, oldest first, optionally only those newer than an ISO time. */
  function list(since) {
    const all = load();
    return since ? all.filter((e) => String(e.receivedAt || '') > since) : all;
  }

  return { file, append, list, load };
}

module.exports = {
  createClient,
  createDeliveryStore,
  configFromEnv,
  status,
  apiUrl,
  DEFAULT_VERSION,
  MIN_SEND_INTERVAL_MS,
  IDEMPOTENCY_TTL_MS,
};
