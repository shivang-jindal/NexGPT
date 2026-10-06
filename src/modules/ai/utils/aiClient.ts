import { getProvider, probeModelFor, type ProviderDef } from './aiProviders';

/**
 * Unified AI client.
 *
 * One call path for every provider, built so the guarantees the Gemini-only
 * client already had are preserved for all of them:
 *
 * 1. **Key rotation.** A key that answers with a quota/permission error is
 *    retired in-memory and the next key is tried, so a depleted quota degrades
 *    to the next key instead of failing the request.
 * 2. **Keys never travel in a URL.** Auth is always a header, so keys cannot
 *    leak into server logs, proxy logs, or browser history.
 * 3. **Keys are never echoed.** Failures quote the key *label* only.
 * 4. **Nothing throws for an expected failure.** The sidebar needs to show
 *    *why* something failed, so every failure comes back as `ok: false`.
 */

export interface AIKey {
  id: string;
  label: string;
  apiKey: string;
  /**
   * Optional on input: keys persisted before NexWork supported multiple
   * providers carry no provider field and are backfilled to 'gemini' on load.
   * Every call site below normalises it before use.
   */
  provider?: string;
  exhausted: boolean;
  exhaustedAt?: string;
  lastError?: string;
  createdAt: string;
  lastUsedAt?: string;
  calls: number;
}

export interface AITurn {
  role: 'user' | 'assistant';
  text: string;
}

export interface AIResult {
  ok: boolean;
  text?: string;
  error?: string;
  usedKeyId?: string;
  usedKeyLabel?: string;
  skippedKeyIds?: string[];
  allKeysExhausted?: boolean;
  status?: number;
  provider?: string;
  model?: string;
}

export interface CallOptions {
  keys: AIKey[];
  provider?: string;
  model?: string;
  systemInstruction?: string;
  temperature?: number;
  maxOutputTokens?: number;
  signal?: AbortSignal;
  /** Overrides the provider's default host (self-hosted gateways). */
  baseUrl?: string;
  onKeyExhausted?: (keyId: string, reason: string) => void;
  onKeyUsed?: (keyId: string) => void;
}

/* -------------------------------------------------------------------------- */
/* Error classification                                                        */
/* -------------------------------------------------------------------------- */

/**
 * True when the failure means "this key has no usable quota left".
 *
 * Deliberately generous: retiring a key on a rate-limit is recoverable (the
 * next key takes over), whereas failing the request is not. Retiring too early
 * costs a key; retiring too late costs the user a failed action.
 */
export function isQuotaError(status: number, body: string): boolean {
  if (status === 429) return true;
  if (status === 401 || status === 403) return true;
  const s = body.toLowerCase();
  return (
    s.includes('resource_exhausted') ||
    s.includes('quota') ||
    s.includes('rate limit') ||
    s.includes('rate_limit') ||
    s.includes('insufficient_quota') ||
    s.includes('billing') ||
    s.includes('credit balance') ||
    s.includes('permission_denied')
  );
}

function isAbort(err: unknown): boolean {
  return err instanceof DOMException && err.name === 'AbortError';
}

/* -------------------------------------------------------------------------- */
/* Auth headers                                                                */
/* -------------------------------------------------------------------------- */

/** Builds auth headers for a transport. The key is only ever a header value. */
function authHeaders(p: ProviderDef, apiKey: string): Record<string, string> {
  switch (p.authHeader) {
    case 'x-goog-api-key':
      return { 'x-goog-api-key': apiKey };
    case 'x-api-key':
      return {
        'x-api-key': apiKey,
        // Anthropic refuses browser-originated calls without this opt-in.
        'anthropic-dangerous-direct-browser-access': 'true',
        'anthropic-version': '2023-06-01',
      };
    default:
      return { Authorization: `Bearer ${apiKey}` };
  }
}

/* -------------------------------------------------------------------------- */
/* Request shapes                                                              */
/* -------------------------------------------------------------------------- */

interface RawResponse {
  status: number;
  text: string;
  data: Record<string, unknown>;
}

async function post(
  url: string,
  headers: Record<string, string>,
  body: unknown,
  signal?: AbortSignal
): Promise<RawResponse> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
    signal,
  });
  let data: Record<string, unknown> = {};
  const raw = await res.text();
  try {
    data = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
  } catch {
    /* non-JSON error body; the text is reported instead */
  }
  return { status: res.status, text: raw, data };
}

function root(baseUrl: string) {
  return baseUrl.replace(/\/+$/, '');
}

/** Gemini `generateContent`. */
async function callGeminiTransport(
  p: ProviderDef,
  base: string,
  model: string,
  apiKey: string,
  turns: AITurn[],
  opts: CallOptions
): Promise<RawResponse> {
  // Gemini requires the conversation to begin with a `user` turn.
  const trimmed = turns.filter((t) => t.text.trim().length > 0);
  const firstUser = trimmed.findIndex((t) => t.role === 'user');
  const relevant = firstUser === -1 ? trimmed : trimmed.slice(firstUser);

  return post(
    `${root(base)}/models/${model}:generateContent`,
    authHeaders(p, apiKey),
    {
      contents: relevant.map((t) => ({
        role: t.role === 'user' ? 'user' : 'model',
        parts: [{ text: t.text }],
      })),
      ...(opts.systemInstruction
        ? { systemInstruction: { parts: [{ text: opts.systemInstruction }] } }
        : {}),
      generationConfig: {
        temperature: opts.temperature ?? 0.7,
        maxOutputTokens: opts.maxOutputTokens ?? 1024,
      },
    },
    opts.signal
  );
}

/** OpenAI-compatible `chat/completions`. Covers ChatGPT, Space Bunny, Omni Route. */
async function callOpenAITransport(
  p: ProviderDef,
  base: string,
  model: string,
  apiKey: string,
  turns: AITurn[],
  opts: CallOptions
): Promise<RawResponse> {
  const messages = [
    ...(opts.systemInstruction ? [{ role: 'system', content: opts.systemInstruction }] : []),
    ...turns
      .filter((t) => t.text.trim().length > 0)
      .map((t) => ({ role: t.role === 'user' ? 'user' : 'assistant', content: t.text })),
  ];

  return post(
    `${root(base)}/chat/completions`,
    authHeaders(p, apiKey),
    {
      model,
      messages,
      temperature: opts.temperature ?? 0.7,
      max_tokens: opts.maxOutputTokens ?? 1024,
    },
    opts.signal
  );
}

/** Anthropic `messages`. */
async function callAnthropicTransport(
  p: ProviderDef,
  base: string,
  model: string,
  apiKey: string,
  turns: AITurn[],
  opts: CallOptions
): Promise<RawResponse> {
  // Anthropic takes the system prompt out of band, not as a message.
  const messages = turns
    .filter((t) => t.text.trim().length > 0)
    .map((t) => ({ role: t.role === 'user' ? 'user' : 'assistant', content: t.text }));

  return post(
    `${root(base)}/messages`,
    authHeaders(p, apiKey),
    {
      model,
      messages,
      ...(opts.systemInstruction ? { system: opts.systemInstruction } : {}),
      temperature: opts.temperature ?? 0.7,
      max_tokens: opts.maxOutputTokens ?? 1024,
    },
    opts.signal
  );
}

/* -------------------------------------------------------------------------- */
/* Response extraction                                                         */
/* -------------------------------------------------------------------------- */

function extractText(p: ProviderDef, data: Record<string, unknown>): string {
  if (p.transport === 'gemini') {
    const candidates = data.candidates as
      | Array<{ content?: { parts?: Array<{ text?: string }> } }>
      | undefined;
    return (candidates?.[0]?.content?.parts ?? []).map((x) => x.text ?? '').join('').trim();
  }
  if (p.transport === 'anthropic') {
    const content = data.content as Array<{ type?: string; text?: string }> | undefined;
    return (content ?? [])
      .filter((c) => c.type === 'text' || typeof c.text === 'string')
      .map((c) => c.text ?? '')
      .join('')
      .trim();
  }
  const choices = data.choices as Array<{ message?: { content?: string } }> | undefined;
  return (choices?.[0]?.message?.content ?? '').toString().trim();
}

/** Best-effort human-readable error text from any of the three shapes. */
function errorText(p: ProviderDef, res: RawResponse): string {
  const err = res.data.error as { message?: string } | undefined;
  if (err?.message) return err.message;
  const choices = res.data.choices as Array<{ message?: { content?: string } }> | undefined;
  if (choices?.[0]?.message?.content) return String(choices[0].message.content);
  void p;
  return res.text.slice(0, 300);
}

/* -------------------------------------------------------------------------- */
/* Public API                                                                  */
/* -------------------------------------------------------------------------- */

/**
 * Sends a conversation to whichever provider the keys belong to, rotating
 * through the key pool when one runs out of quota.
 */
export async function callAI(turns: AITurn[], opts: CallOptions): Promise<AIResult> {
  // Normalise: a missing provider means Gemini (pre-multi-provider keys).
  const providerOf = (k: AIKey) => k.provider ?? 'gemini';
  const providerId = opts.provider ?? (opts.keys[0] ? providerOf(opts.keys[0]) : 'gemini');
  const p = getProvider(providerId);
  const model = opts.model ?? p.defaultModel;
  const base = opts.baseUrl ?? p.baseUrl;

  // Only consider keys belonging to the requested provider: mixing a ChatGPT key
  // into a Gemini request would burn the key and leak it to the wrong host.
  const usable = opts.keys.filter(
    (k) => providerOf(k) === providerId && k.apiKey.trim().length > 0,
  );

  if (usable.length === 0) {
    return {
      ok: false,
      provider: providerId,
      error: `No ${p.label} API keys configured. Add one in Settings → AI to start.`,
    };
  }
  if (turns.filter((t) => t.text.trim()).length === 0) {
    return { ok: false, provider: providerId, error: 'Nothing to send.' };
  }

  const skippedKeyIds: string[] = [];
  let lastError = '';
  let lastStatus = 0;

  for (const key of usable) {
    if (key.exhausted) {
      skippedKeyIds.push(key.id);
      continue;
    }

    try {
      const send = () => {
        if (p.transport === 'gemini') {
          return callGeminiTransport(p, base, model, key.apiKey, turns, opts);
        }
        if (p.transport === 'anthropic') {
          return callAnthropicTransport(p, base, model, key.apiKey, turns, opts);
        }
        return callOpenAITransport(p, base, model, key.apiKey, turns, opts);
      };

      const res = await send();

      if (res.status === 200) {
        const text = extractText(p, res.data);
        if (text) {
          opts.onKeyUsed?.(key.id);
          return {
            ok: true,
            text,
            provider: providerId,
            model,
            usedKeyId: key.id,
            usedKeyLabel: key.label,
            skippedKeyIds,
          };
        }
        // 200 with no text: a safety block or an empty completion. Not a quota
        // problem, so try the next key without retiring this one.
        lastError = `${p.label} returned an empty response. Try rephrasing.`;
        lastStatus = res.status;
        continue;
      }

      const body = errorText(p, res);
      if (isQuotaError(res.status, body)) {
        opts.onKeyExhausted?.(key.id, body || `HTTP ${res.status}`);
        lastError = `Key "${key.label}" is out of quota.`;
        lastStatus = res.status;
        continue;
      }

      // Non-quota failure (bad request, upstream error): stop, the next key will
      // hit the same wall.
      lastError = body || `${p.label} returned HTTP ${res.status}.`;
      lastStatus = res.status;
      break;
    } catch (err) {
      if (isAbort(err)) return { ok: false, provider: providerId, error: 'Request cancelled.' };
      lastError = err instanceof Error ? `Network error: ${err.message}` : 'Network error.';
      lastStatus = 0;
      break;
    }
  }

  const dead = usable.filter((k) => k.exhausted || skippedKeyIds.includes(k.id)).length;

  return {
    ok: false,
    provider: providerId,
    model,
    error:
      dead >= usable.length
        ? `All ${usable.length} ${p.label} key${usable.length === 1 ? '' : 's'} are out of quota. Add another key to continue.`
        : lastError || `${p.label} request failed.`,
    skippedKeyIds,
    allKeysExhausted: dead >= usable.length,
    status: lastStatus,
  };
}

/**
 * Validates a single key with a tiny request, so a bad key is caught before the
 * user saves it. Uses the cheapest model the provider offers.
 */
export async function verifyAIKey(
  providerId: string,
  apiKey: string,
  baseUrl?: string,
  signal?: AbortSignal,
): Promise<{ ok: boolean; error?: string; exhausted?: boolean }> {
  const p = getProvider(providerId);
  const trimmed = apiKey.trim();
  if (!trimmed) return { ok: false, error: 'Key is empty.' };

  const model = probeModelFor(providerId);
  const base = baseUrl ?? p.baseUrl;
  const probeOpts: CallOptions = {
    keys: [],
    provider: providerId,
    model,
    maxOutputTokens: 8,
    signal,
  };

  try {
    let res: RawResponse;
    if (p.transport === 'gemini') {
      res = await post(
        `${root(base)}/models/${model}:generateContent`,
        authHeaders(p, trimmed),
        {
          contents: [{ role: 'user', parts: [{ text: 'ping' }] }],
          generationConfig: { maxOutputTokens: 4 },
        },
        signal
      );
    } else if (p.transport === 'anthropic') {
      res = await post(
        `${root(base)}/messages`,
        authHeaders(p, trimmed),
        {
          model,
          messages: [{ role: 'user', content: 'ping' }],
          max_tokens: 8,
        },
        signal
      );
    } else {
      res = await post(
        `${root(base)}/chat/completions`,
        authHeaders(p, trimmed),
        { model, messages: [{ role: 'user', content: 'ping' }], max_tokens: 8 },
        signal
      );
    }

    if (res.status === 200) return { ok: true };

    const body = errorText(p, res);
    if (isQuotaError(res.status, body)) {
      return {
        ok: false,
        exhausted: true,
        error: res.status === 429 ? 'Key is valid but its quota is already exhausted.' : body,
      };
    }
    return { ok: false, error: body || `${p.label} returned HTTP ${res.status}.` };
  } catch (err) {
    if (isAbort(err)) return { ok: false, error: 'Cancelled.' };
    void probeOpts;
    return {
      ok: false,
      error: err instanceof Error ? `Network error: ${err.message}` : 'Network error.',
    };
  }
}
