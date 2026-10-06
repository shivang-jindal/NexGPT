/**
 * Browser-side Supabase client.
 *
 * ## Why a singleton
 *
 * `createClient()` is comparatively expensive (it sets up fetch interception,
 * auth state listeners and a realtime channel manager). Creating one per
 * component or per render would multiply that cost and, worse, give you
 * several independent auth-state subscriptions. One cached instance per page
 * load is the documented pattern.
 *
 * ## Why it returns `null` instead of throwing
 *
 * Supabase is optional infrastructure for this app: with no key configured,
 * everything falls back to local storage and the disk-backed backend. Throwing
 * at module scope would take down the entire bundle for a user who simply has
 * not set up a project yet. Callers get `null` and branch on it.
 *
 * ## Server-side access
 *
 * There is no "server" in the browser bundle. The privileged counterpart lives
 * in `sidecar/supabase.cjs`, runs in Node, and reads its key from
 * `process.env.SUPABASE_SERVICE_ROLE_KEY` — a variable with no `VITE_` prefix,
 * so it can never be inlined into this code.
 */

import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { getSupabaseConfig } from './env';
import type { Database } from './types';

let cached: SupabaseClient<Database> | null = null;
let cachedFor: string | null = null;

/**
 * Returns the shared browser client, or `null` when Supabase is not configured.
 *
 * The cache key includes the URL so that changing `.env.local` and reloading
 * cannot hand back a client pointed at the previous project.
 */
export function getSupabaseClient(): SupabaseClient<Database> | null {
  const result = getSupabaseConfig();
  if (!result.ok) return null;

  const { url, publishableKey } = result.config;
  if (cached && cachedFor === url) return cached;

  cached = createClient<Database>(url, publishableKey, {
    auth: {
      // Session persistence in localStorage. If the app later needs
      // httpOnly cookies (with the backend acting on the user's behalf),
      // switch to `persistSession: false` and let `sidecar/` own the cookie —
      // see the note in README-WHOLESALER.md.
      persistSession: true,
      autoRefreshToken: true,
      // Supabase honours this for cross-tab token refresh.
      detectSessionInUrl: true,
    },
    global: {
      headers: { 'x-application-name': 'workos' },
    },
  });
  cachedFor = url;
  return cached;
}

/**
 * Same as {@link getSupabaseClient} but throws.
 *
 * Use only in code paths that genuinely cannot proceed without Supabase, so
 * the failure is loud rather than silently swallowed. The message names the
 * missing variables and never includes any value.
 */
export function requireSupabaseClient(): SupabaseClient<Database> {
  const result = getSupabaseConfig();
  if (!result.ok) throw new Error(result.reason);
  const client = getSupabaseClient();
  if (!client) throw new Error('Supabase client failed to initialise despite a valid configuration.');
  return client;
}

/** Drops the cached client. Used by tests and the Settings reset action. */
export function resetSupabaseClient(): void {
  cached = null;
  cachedFor = null;
}
