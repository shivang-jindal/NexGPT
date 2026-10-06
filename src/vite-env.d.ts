/// <reference types="vite/client" />

/**
 * Ambient Vite types.
 *
 * Without this reference `import.meta.env` is untyped, which is how the
 * Supabase environment reader in `src/shared/services/supabase/env.ts` fails to
 * compile. Vite scaffolds this file by default; it was missing here.
 *
 * The `ImportMetaEnv` block below narrows the variables this app actually
 * reads. Everything else on `import.meta.env` stays `any`-ish, so a typo like
 * `import.meta.env.VITE_SUPABSE_URL` will not be caught — only the variables
 * declared here are checked.
 */
interface ImportMetaEnv {
  /** Supabase project REST/Auth base URL. */
  readonly VITE_SUPABASE_URL?: string;
  /** Supabase publishable key (or the legacy anon key). */
  readonly VITE_SUPABASE_PUBLISHABLE_KEY?: string;
  /** Legacy name for the anon key; still accepted as a fallback. */
  readonly VITE_SUPABASE_ANON_KEY?: string;
  /** Opt-in to running the connection probe outside development. */
  readonly VITE_SUPABASE_ENABLE_PROBE?: string;
  /** Overrides the backend base URL. */
  readonly VITE_BACKEND_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
