import type { AIProvider } from '@/shared/types';

/**
 * Gemini (Google AI Studio) client — **free tier only**.
 *
 * Two hard rules are enforced here rather than trusted to the UI:
 *
 * 1. **Free models only.** `assertFreeModel` rejects any model that is not on
 *    the allow-list, so a paid model can never be dialled by accident (e.g. by
 *    a stale value persisted from an earlier session).
 * 2. **Key rotation.** `callGemini` walks the key pool. A key that answers with
 *    a quota/permission error is marked exhausted and the next key is tried, so
 *    a depleted free quota degrades to the next key instead of failing.
 *
 * No SDK is used — this talks to the public REST endpoint directly, which keeps
 * the bundle small and makes the request shape auditable.
 */

/* ------------------------------------------------------------------ */
/* Free-tier configuration                                             */
/* ------------------------------------------------------------------ */

/**
 * Models served on the Gemini free tier.
 *
 * `gemini-1.5-pro` is intentionally absent: on the free tier it is heavily
 * throttled, so `flash` is the reliable default.
 */
export const FREE_GEMINI_MODELS = [
  'gemini-2.0-flash',
  'gemini-1.5-flash',
  'gemini-1.5-flash-8b',
] as const;

export type FreeGeminiModel = (typeof FREE_GEMINI_MODELS)[number];

export const DEFAULT_FREE_MODEL: FreeGeminiModel = 'gemini-2.0-flash';

const API_ROOT = 'https://generativelanguage.googleapis.com/v1beta';

/** Cheap, fast model used to validate a key without spending real tokens. */
const PROBE_MODEL: FreeGeminiModel = 'gemini-2.0-flash';

export function isFreeModel(model: string): model is FreeGeminiModel {
  return (FREE_GEMINI_MODELS as readonly string[]).includes(model);
}

export class PaidModelError extends Error {
  constructor(model: string) {
    super(
      `"${model}" is not on the Gemini free allow-list. NexWork only uses free-tier models so it never incurs a bill. Pick one of: ${FREE_GEMINI_MODELS.join(', ')}.`,
    );
    this.name = 'PaidModelError';
  }
}

/* ------------------------------------------------------------------ */
/* Types                                                               */
/* ------------------------------------------------------------------ */

export interface GeminiKey {
  id: string;
  label: string;
  apiKey: string;
  /**
   * Which provider this key belongs to. Absent on keys saved before NexWork
   * supported multiple providers; those are Gemini keys and are backfilled on
   * load, never dropped.
   */
  provider?: string;
  /** Set once the key answers with a quota/permission error. */
  exhausted: boolean;
  exhaustedAt?: string;
  /** Why it was exhausted, for display in the UI. */
  lastError?: string;
  createdAt: string;
  lastUsedAt?: string;
  /** Rolling count of successful calls, shown per key. */
  calls: number;
}

export interface GeminiTurn {
  role: 'user' | 'model';
  text: string;
}

export interface GeminiResult {
  ok: boolean;
  text?: string;
  error?: string;
  /** Which key actually served the request. */
  usedKeyId?: string;
  usedKeyLabel?: string;
  /** Keys that were skipped because they were already exhausted. */
  skippedKeyIds?: string[];
  /** True when every key in the pool failed. */
  allKeysExhausted?: boolean;
  /** Present when the request was rejected for a non-quota reason. */
  status?: number;
}

/* ------------------------------------------------------------------ */
/* Request helpers                                                     */
/* ------------------------------------------------------------------ */

interface GeminiPart {
  text: string;
}

interface GeminiContent {
  role: 'user' | 'model';
  parts: GeminiPart[];
}

interface GenerateResponse {
  candidates?: Array<{
    content?: { parts?: Array<{ text?: string }> };
    finishReason?: string;
  }>;
  promptFeedback?: { blockReason?: string };
  error?: { message?: string; status?: string; code?: number };
}

/**
 * Converts the app's turn list into Gemini's `contents` shape.
 *
 * Gemini requires the conversation to start with a `user` turn; a leading
 * `model` turn is rejected with a 400.
 */
export function toGeminiContents(turns: GeminiTurn[]): GeminiContent[] {
  const trimmed = turns.filter((t) => t.text.trim().length > 0);
  const firstUser = trimmed.findIndex((t) => t.role === 'user');
  const relevant = firstUser === -1 ? trimmed : trimmed.slice(firstUser);
  return relevant.map((t) => ({
    role: t.role,
    parts: [{ text: t.text }],
  }));
}

/**
 * True when an error means "this key has no usable free quota left".
 *
 * Covers the shapes we have seen in practice: HTTP 429, `RESOURCE_EXHAUSTED`,
 * and permission errors that mean the free tier is not enabled for the project.
 */
export function isQuotaError(status: number, body: string): boolean {
  if (status === 429) return true;
  const s = body.toLowerCase();
  return (
    s.includes('resource_exhausted') ||
    s.includes('quota exceeded') ||
    s.includes('rate limit') ||
    s.includes('exceeded your current quota') ||
    // Free tier not enabled on the backing project.
    s.includes('billing') ||
    s.includes('api key not valid') ||
    s.includes('permission_denied') ||
    s.includes('consumer quota')
  );
}

async function request(
  model: string,
  apiKey: string,
  body: unknown,
  signal?: AbortSignal,
): Promise<{ status: number; data: GenerateResponse }> {
  const res = await fetch(`${API_ROOT}/models/${model}:generateContent`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      // Header-based auth keeps the key out of the query string and logs.
      'x-goog-api-key': apiKey,
    },
    body: JSON.stringify(body),
    signal,
  });

  let data: GenerateResponse = {};
  try {
    data = (await res.json()) as GenerateResponse;
  } catch {
    /* non-JSON error body */
  }
  return { status: res.status, data };
}

/* ------------------------------------------------------------------ */
/* Public API                                                          */
/* ------------------------------------------------------------------ */

export interface CallOptions {
  /** Key pool in priority order. */
  keys: GeminiKey[];
  /** Model to use. Must be free-tier. */
  model?: string;
  /** System instruction, e.g. "You draft WhatsApp replies for a textile shop." */
  systemInstruction?: string;
  temperature?: number;
  maxOutputTokens?: number;
  signal?: AbortSignal;
  /**
   * Called when a key is exhausted, so the caller can persist the new state.
   * Returning the updated pool keeps this function pure w.r.t. the store.
   */
  onKeyExhausted?: (keyId: string, reason: string) => void;
  /** Called after a successful call, for per-key usage counters. */
  onKeyUsed?: (keyId: string) => void;
}

/**
 * Sends one turn to Gemini, rotating through the key pool on quota failure.
 *
 * Never throws for an expected failure — quota exhaustion, invalid keys and
 * network errors all come back as `ok: false` with an explanation, because the
 * sidebar needs to show *why* rather than crash.
 */
export async function callGemini(
  turns: GeminiTurn[],
  opts: CallOptions,
): Promise<GeminiResult> {
  const model = opts.model ?? DEFAULT_FREE_MODEL;

  if (!isFreeModel(model)) {
    return { ok: false, error: new PaidModelError(model).message };
  }

  const usable = opts.keys.filter((k) => k.apiKey.trim().length > 0);
  if (usable.length === 0) {
    return {
      ok: false,
      error: 'No Gemini API keys configured. Add one in the AI sidebar to start.',
    };
  }

  const contents = toGeminiContents(turns);
  if (contents.length === 0) {
    return { ok: false, error: 'Nothing to send.' };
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
      const { status, data } = await request(
        model,
        key.apiKey,
        {
          contents,
          ...(opts.systemInstruction
            ? {
                systemInstruction: {
                  parts: [{ text: opts.systemInstruction }],
                },
              }
            : {}),
          generationConfig: {
            temperature: opts.temperature ?? 0.7,
            maxOutputTokens: opts.maxOutputTokens ?? 1024,
          },
        },
        opts.signal,
      );

      if (status === 200) {
        const text = (data.candidates?.[0]?.content?.parts ?? [])
          .map((p) => p.text ?? '')
          .join('')
          .trim();

        if (text) {
          opts.onKeyUsed?.(key.id);
          return {
            ok: true,
            text,
            usedKeyId: key.id,
            usedKeyLabel: key.label,
            skippedKeyIds,
          };
        }

        // 200 with no text: blocked by safety filters, or empty completion.
        const blocked = data.promptFeedback?.blockReason;
        lastError = blocked
          ? `Blocked by Gemini safety filters (${blocked}). Rephrase the request.`
          : 'Gemini returned an empty response. Try rephrasing.';
        lastStatus = status;
        // Not a quota problem, so try the next key but do not retire this one.
        continue;
      }

      const body = data.error?.message ?? '';
      if (isQuotaError(status, body)) {
        // Retire this key and immediately try the next one.
        opts.onKeyExhausted?.(key.id, body || `HTTP ${status}`);
        lastError = `Key "${key.label}" is out of free quota.`;
        lastStatus = status;
        continue;
      }

      // Non-quota failure: e.g. 400 bad request, 500 upstream. Do not retire.
      lastError = body || `Gemini returned HTTP ${status}.`;
      lastStatus = status;
      break;
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return { ok: false, error: 'Request cancelled.' };
      }
      lastError =
        err instanceof Error
          ? `Network error: ${err.message}`
          : 'Network error talking to Gemini.';
      lastStatus = 0;
      break;
    }
  }

  const exhaustedCount = usable.filter(
    (k) => k.exhausted || skippedKeyIds.includes(k.id),
  ).length;

  return {
    ok: false,
    error: exhaustedCount >= usable.length
      ? `All ${usable.length} Gemini key${usable.length === 1 ? '' : 's'} are out of free quota. Add another key to continue.`
      : lastError || 'Gemini request failed.',
    skippedKeyIds,
    allKeysExhausted: exhaustedCount >= usable.length,
    status: lastStatus,
  };
}

/**
 * Validates a single key with a one-token request.
 *
 * Used by the "Test key" button so a bad key is caught before it is saved.
 */
export async function verifyGeminiKey(
  apiKey: string,
  signal?: AbortSignal,
): Promise<{ ok: boolean; error?: string; exhausted?: boolean }> {
  const trimmed = apiKey.trim();
  if (!trimmed) return { ok: false, error: 'Key is empty.' };

  try {
    const { status, data } = await request(
      PROBE_MODEL,
      trimmed,
      { contents: [{ role: 'user', parts: [{ text: 'ping' }] }], generationConfig: { maxOutputTokens: 4 } },
      signal,
    );

    if (status === 200) return { ok: true };

    const body = data.error?.message ?? '';
    if (isQuotaError(status, body)) {
      return {
        ok: false,
        exhausted: true,
        error:
          status === 429
            ? 'Key is valid but its free-tier quota is already exhausted.'
            : body || 'Key rejected.',
      };
    }
    return { ok: false, error: body || `Gemini returned HTTP ${status}.` };
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      return { ok: false, error: 'Cancelled.' };
    }
    return {
      ok: false,
      error: err instanceof Error ? `Network error: ${err.message}` : 'Network error.',
    };
  }
}

/** Human-readable labels for the provider dropdown. */
export const GEMINI_PROVIDER_TYPE: AIProvider['type'] = 'gemini';

/** Where to obtain a free key. */
export const GEMINI_KEY_URL = 'https://aistudio.google.com/apikey';
