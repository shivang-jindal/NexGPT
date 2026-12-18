/**
 * Sync policy: what may leave this machine, and in what shape.
 *
 * ## Why this file has no imports
 *
 * Everything here is pure. That is deliberate: this module holds the one
 * security property the whole sync path rests on — that the AI key pool is never
 * uploaded — and a pure module can be compiled and exercised directly by
 * `scripts/test-sync-policy.mjs` with no Firebase, no network and no browser.
 *
 * The alternative was for the test to slice declarations out of a larger module's
 * source text. That failed repeatedly: type annotations, `as const`, and bare
 * object literals each broke it in turn, and a test that silently stops testing
 * is worse than none.
 *
 * Firestore IO lives in `sync.ts` and imports this.
 */

/**
 * Never leaves this machine.
 *
 * A deny list rather than an allow list, on purpose. A new credential-bearing
 * field added to the store later must fail loudly in review, not be silently
 * shipped to the cloud because someone forgot to add it here. The tests assert
 * this by introducing plausible secret fields and checking each one is held back.
 */
export const LOCAL_ONLY = {
  /**
   * The AI key pool. Bearer credentials for paid third-party APIs. The explicit
   * instruction is that these live on local disk only and are never synced.
   */
  aiProviders: 'bearer credentials for paid AI APIs',

  /**
   * WhatsApp bridge session. Holds the paired-device tokens. Leaking these hands
   * over the messaging account, so they are handled exactly like the AI keys.
   */
  whatsappSession: 'paired-device tokens for the WhatsApp bridge',

  /**
   * Local audit log. A local-only trail by design; syncing it would turn a
   * tamper-evident on-disk record into a shared mutable one.
   */
  localAuditLogs: 'local-only audit trail by design',

  /** Transient hydration flag; meaningless in another session. */
  hydrated: 'transient hydration flag',

  /** A pointer into this device's chat session. */
  activeAiChatId: 'session-local pointer',
} as const;

export type LocalOnlyKey = keyof typeof LOCAL_ONLY;

/** Collections written one document per record, so two devices can edit different rows. */
export const REMOTE_COLLECTIONS = [
  'stockItems',
  'stockChangeLogs',
  'audienceContacts',
  'audienceLists',
  'whatsappCampaigns',
  'whatsappMessageLogs',
  'messageTemplates',
  'automationRules',
  'automationLogs',
  'outOfStockPrompts',
  'restockEntries',
  'aiChatSessions',
] as const;

/**
 * Records with a single natural identity, written as one document rather than a
 * collection — there is no id to key them by and inventing one would be noise.
 */
export const SINGLETONS = ['appSettings'] as const;

export type RemoteKey = (typeof REMOTE_COLLECTIONS)[number];

const REMOTE_SET: ReadonlySet<string> = new Set(REMOTE_COLLECTIONS as readonly string[]);
const SINGLETON_SET: ReadonlySet<string> = new Set(SINGLETONS as readonly string[]);

export interface Partitioned {
  remote: Record<string, unknown>;
  local: Record<string, unknown>;
  /** Present and not synced, so a newly added field is visible rather than assumed handled. */
  ignored: string[];
}

/**
 * Split a store snapshot into the half that may be sent and the half that may not.
 *
 * Total: every input key lands in `remote`, `local`, or `ignored`, and never in
 * two of them. The tests assert that, because a key that went missing would be
 * data loss that only showed up later.
 */
export function partition(state: Record<string, unknown>): Partitioned {
  const remote: Record<string, unknown> = {};
  const local: Record<string, unknown> = {};
  const ignored: string[] = [];

  for (const [key, value] of Object.entries(state)) {
    if (key in LOCAL_ONLY) {
      local[key] = value;
      continue;
    }
    if (REMOTE_SET.has(key) || SINGLETON_SET.has(key)) {
      remote[key] = value;
      continue;
    }
    // Actions, and anything unrecognised. Not synced, but reported.
    if (typeof value !== 'function') {
      local[key] = value;
      ignored.push(key);
    }
  }

  return { remote, local, ignored };
}

/** True when this key must never be written to Firestore. */
export function isLocalOnly(key: string): boolean {
  return key in LOCAL_ONLY;
}

/** True when this key is written as one document rather than a collection. */
export function isSingleton(key: string): boolean {
  return SINGLETON_SET.has(key);
}

/* -------------------------------------------------------------------------- */
/* Credential scrubbing: the second line of defence                             */
/* -------------------------------------------------------------------------- */

/**
 * Single tokens that mark a field as credential-bearing.
 *
 * Matched after tokenisation rather than by regex, so `openaiApiKey` is caught
 * while `monkey` is not.
 */
const CREDENTIAL_TOKENS: ReadonlySet<string> = new Set([
  'key',
  'keys',
  'secret',
  'secrets',
  'token',
  'tokens',
  'password',
  'passwd',
  'pwd',
  'credential',
  'credentials',
  'signature',
  'authorization',
  'auth',
  'bearer',
]);

/**
 * Multi-word credential names, matched as adjacent token pairs or whole names.
 *
 * Needed because `serviceAccount` tokenises to [service, account] and neither
 * half is credential-shaped on its own — yet it is the single most dangerous
 * thing that could be nested in a synced record.
 */
const CREDENTIAL_PHRASES: ReadonlySet<string> = new Set([
  'apikey',
  'secretkey',
  'accesskey',
  'privatekey',
  'clientsecret',
  'serviceaccount',
  'serviceaccountkey',
  'refreshtoken',
  'idtoken',
  'authtoken',
  'bearertoken',
  'sessiontoken',
]);

/** Business fields whose names collide with the rules above. */
export const CREDENTIAL_ALLOW: ReadonlySet<string> = new Set([
  // Inventory and commerce fields whose names end in "key".
  'sortKey',
  'keyNumber',
  'keyword',
  'keyboard',
]);

/**
 * Split an identifier into lowercase tokens.
 *
 * Breaks on camelCase boundaries, digit transitions and any non-alphanumeric
 * run, so `stripeSecretKey`, `stripe_secret_key` and `STRIPE_SECRET_KEY` all
 * yield the same tokens.
 */
export function tokenizeField(name: string): string[] {
  return name
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .replace(/[^A-Za-z0-9]+/g, ' ')
    .toLowerCase()
    .split(' ')
    .filter(Boolean);
}

export function isCredentialField(name: string): boolean {
  if (CREDENTIAL_ALLOW.has(name)) return false;

  const tokens = tokenizeField(name);
  if (tokens.some((t) => CREDENTIAL_TOKENS.has(t))) return true;

  // Adjacent pairs catch the compound names.
  for (let i = 0; i + 1 < tokens.length; i++) {
    if (CREDENTIAL_PHRASES.has(tokens[i] + tokens[i + 1])) return true;
  }

  return CREDENTIAL_PHRASES.has(tokens.join(''));
}

export const REDACTED = '[redacted-before-sync]';

/**
 * Recursively replaces credential-shaped fields with a marker.
 *
 * The marker rather than a delete, so a malformed record stays visible after a
 * round trip instead of quietly changing shape.
 *
 * This guards against a credential nested inside an otherwise-synced record.
 * `partition` is structural and rests on nobody later nesting an `apiKey` under
 * `stockItems`; this makes the guarantee survive the store shape changing.
 */
export function scrubCredentials<T>(value: T): unknown {
  if (Array.isArray(value)) return value.map(scrubCredentials);
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = isCredentialField(k) ? REDACTED : scrubCredentials(v);
    }
    return out;
  }
  return value;
}

/**
 * Prepares a value for Firestore: scrubs credentials, then coerces the values
 * Firestore rejects outright.
 *
 * `undefined` and non-finite numbers are rejected by the client SDK, and `NaN`
 * reaching storage as `null` is how a quantity silently becomes zero.
 */
export function sanitise(value: unknown): unknown {
  if (value === undefined) return null;
  if (typeof value === 'number' && !Number.isFinite(value)) return null;
  if (Array.isArray(value)) return value.map(sanitise);
  if (value && typeof value === 'object') {
    const scrubbed = scrubCredentials(value) as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(scrubbed)) {
      out[k] = sanitise(v);
    }
    return out;
  }
  return value;
}

/** Firestore document ids cannot be empty or contain a slash. */
export function isUsableDocId(id: unknown): id is string {
  if (typeof id !== 'string') return false;
  const trimmed = id.trim();
  return trimmed.length > 0 && !trimmed.includes('/');
}