/**
 * Supabase environment resolution and validation.
 *
 * ## Why these are `VITE_`-prefixed and not `NEXT_PUBLIC_`
 *
 * The usual Supabase + Next.js guide uses `NEXT_PUBLIC_SUPABASE_URL`. This
 * project is **not** Next.js — it is a Vite SPA plus a local Node backend
 * (`sidecar/`). Vite only inlines environment variables into the client bundle
 * when they carry the `VITE_` prefix, so a `NEXT_PUBLIC_` variable would be
 * silently unavailable in the browser and the client would fail to initialise
 * with no obvious cause. The names below are therefore `VITE_`-prefixed.
 *
 * ## What must never appear here
 *
 * Only the *publishable* (or legacy `anon`) key may reach the browser. The
 * service-role key is privileged: it bypasses Row Level Security entirely. It
 * belongs to the backend process only and is read there from `process.env` —
 * see `sidecar/supabase.cjs`. Nothing in `src/` may read it, and
 * `vite.config.mts` already denies `.env*` to the dev server filesystem.
 */

export interface SupabasePublicConfig {
  /** Project REST/Auth base URL, e.g. `https://xyzcompany.supabase.co`. */
  readonly url: string;
  /** Publishable (or legacy anon) key. Safe to expose to the browser. */
  readonly publishableKey: string;
}

export type SupabaseConfigResult =
  | { readonly ok: true; readonly config: SupabasePublicConfig }
  | { readonly ok: false; readonly reason: string; readonly missing: readonly string[] };

/** Keys are trimmed and unquoted so a pasted `"..."` value still works. */
function read(name: string): string {
  const raw = (import.meta.env as Record<string, string | undefined>)[name];
  return typeof raw === 'string' ? raw.trim().replace(/^["']|["']$/g, '') : '';
}

/**
 * Resolves the public Supabase configuration.
 *
 * Returns a discriminated union rather than throwing: the app is fully usable
 * without Supabase configured (it falls back to local storage), so a missing
 * key must degrade gracefully instead of taking down the whole bundle.
 */
export function getSupabaseConfig(): SupabaseConfigResult {
  const url = read('VITE_SUPABASE_URL');
  const key = read('VITE_SUPABASE_PUBLISHABLE_KEY') || read('VITE_SUPABASE_ANON_KEY');

  const missing: string[] = [];
  if (!url) missing.push('VITE_SUPABASE_URL');
  if (!key) missing.push('VITE_SUPABASE_PUBLISHABLE_KEY');

  if (missing.length > 0) {
    return {
      ok: false,
      reason: `Supabase is not configured. Missing: ${missing.join(', ')}. Copy .env.example to .env.local and fill it in.`,
      missing,
    };
  }

  // A wrong host is the single most common paste error, and PostgREST fails
  // with an opaque message later. Catch it here instead.
  if (!/^https?:\/\/[a-z0-9-]+\.[a-z0-9.-]+$/i.test(url)) {
    return {
      ok: false,
      reason: 'VITE_SUPABASE_URL does not look like a Supabase project URL (expected https://<ref>.supabase.co).',
      missing: ['VITE_SUPABASE_URL'],
    };
  }

  // New Supabase keys are `sb_publishable_…`; legacy ones are JWTs beginning
  // `eyJ`. Anything else is probably a service-role key pasted into a public
  // variable, which would be a serious leak. Refuse loudly rather than ship it.
  const looksLikeJwt = key.startsWith('eyJ');
  const looksLikePublishable = key.startsWith('sb_publishable_');
  const looksLikeLegacyAnon = looksLikeJwt;
  if (!looksLikePublishable && !looksLikeLegacyAnon) {
    return {
      ok: false,
      reason:
        'VITE_SUPABASE_PUBLISHABLE_KEY does not look like a publishable or anon key. Never put a service-role / secret key in a VITE_ variable — it bypasses RLS and would be readable by anyone.',
      missing: ['VITE_SUPABASE_PUBLISHABLE_KEY'],
    };
  }

  return { ok: true, config: { url: url.replace(/\/$/, ''), publishableKey: key } };
}

/** Convenience predicate for UI that should only render when configured. */
export function isSupabaseConfigured(): boolean {
  return getSupabaseConfig().ok;
}

/**
 * Whether the connection probe may run.
 *
 * The probe issues real HTTP requests to the project. That is fine in
 * development and undesirable in a shipped bundle, so it is opt-in: enabled
 * under `vite dev`, and elsewhere only when explicitly switched on.
 */
export function isProbeEnabled(): boolean {
  if (import.meta.env.DEV) return true;
  return read('VITE_SUPABASE_ENABLE_PROBE') === 'true';
}
