/**
 * Firebase configuration resolution and validation.
 *
 * ## Why `VITE_`-prefixed
 *
 * Same reason as `services/supabase/env.ts`: this is a Vite SPA, and Vite only
 * inlines variables carrying the `VITE_` prefix. Anything else is simply absent
 * in the browser, with no error to explain why.
 *
 * ## Why these values are safe to ship
 *
 * The Firebase web config (`apiKey`, `authDomain`, `projectId`, …) is designed
 * to be public. Firebase publishes it in every client app it ships; it is a
 * project *identifier*, not a credential. Access to Firestore and RTDB is
 * authorised by Security Rules, which evaluate the signed-in user's token on
 * every request.
 *
 * What must never appear here: the Firebase **Admin** SDK, or a service-account
 * JSON blob. Those hold a private key that bypasses Security Rules entirely.
 * They belong in the sidecar only, read from `process.env` under a non-`VITE_`
 * name. `scripts/guard-env.mjs` enforces this and fails the build on violation.
 */

export interface FirebasePublicConfig {
  readonly apiKey: string;
  readonly authDomain: string;
  readonly projectId: string;
  readonly storageBucket: string;
  readonly messagingSenderId: string;
  readonly appId: string;
  /**
   * Realtime Database URL. Optional: RTDB is only usable when this is present,
   * and it is legitimate to run an app with Firestore alone.
   */
  readonly databaseURL?: string;
}

export type FirebaseConfigResult =
  | { readonly ok: true; readonly config: FirebasePublicConfig }
  | { readonly ok: false; readonly reason: string; readonly missing: readonly string[] };

/** Keys are trimmed and unquoted so a pasted `"..."` value still works. */
function read(name: string): string {
  const raw = (import.meta.env as Record<string, string | undefined>)[name];
  return typeof raw === 'string' ? raw.trim().replace(/^["']|["']$/g, '') : '';
}

/**
 * Resolves the public Firebase configuration.
 *
 * Returns a discriminated union rather than throwing, matching the Supabase
 * module. Firebase is optional infrastructure here: with nothing configured the
 * app falls back to local storage, and a missing key must degrade rather than
 * take down the bundle.
 */
export function getFirebaseConfig(): FirebaseConfigResult {
  const apiKey = read('VITE_FIREBASE_API_KEY');
  const authDomain = read('VITE_FIREBASE_AUTH_DOMAIN');
  const projectId = read('VITE_FIREBASE_PROJECT_ID');
  const storageBucket = read('VITE_FIREBASE_STORAGE_BUCKET');
  const messagingSenderId = read('VITE_FIREBASE_MESSAGING_SENDER_ID');
  const appId = read('VITE_FIREBASE_APP_ID');
  const databaseURL = read('VITE_FIREBASE_DATABASE_URL');

  const missing: string[] = [];
  if (!apiKey) missing.push('VITE_FIREBASE_API_KEY');
  if (!authDomain) missing.push('VITE_FIREBASE_AUTH_DOMAIN');
  if (!projectId) missing.push('VITE_FIREBASE_PROJECT_ID');
  if (!storageBucket) missing.push('VITE_FIREBASE_STORAGE_BUCKET');
  if (!messagingSenderId) missing.push('VITE_FIREBASE_MESSAGING_SENDER_ID');
  if (!appId) missing.push('VITE_FIREBASE_APP_ID');

  if (missing.length > 0) {
    return {
      ok: false,
      reason: `Firebase is not configured. Missing: ${missing.join(', ')}. Copy .env.example to .env.local and fill it in.`,
      missing,
    };
  }

  // A Firebase web key is `AIzaSy…`. Rejecting other shapes catches the classic
  // paste error (a service-account JSON, or a Google *OAuth client secret*,
  // either of which would leak real credentials into the bundle).
  if (!/^AIza[0-9A-Za-z_-]{30,}$/.test(apiKey)) {
    return {
      ok: false,
      reason:
        'VITE_FIREBASE_API_KEY does not look like a Firebase web config key (expected AIzaSy…). Never put a service-account JSON or an OAuth client secret here.',
      missing: ['VITE_FIREBASE_API_KEY'],
    };
  }

  if (!/^[a-z0-9-]+\.firebaseapp\.com$/i.test(authDomain)) {
    return {
      ok: false,
      reason: 'VITE_FIREBASE_AUTH_DOMAIN does not look like a Firebase auth domain (expected <project>.firebaseapp.com).',
      missing: ['VITE_FIREBASE_AUTH_DOMAIN'],
    };
  }

  if (databaseURL && !/^https:\/\/[a-z0-9-]+\.firebasedatabase\.app\/?$/i.test(databaseURL)) {
    return {
      ok: false,
      reason:
        'VITE_FIREBASE_DATABASE_URL does not look like a Realtime Database URL (expected https://<project>-default-rtdb.<region>.firebasedatabase.app).',
      missing: ['VITE_FIREBASE_DATABASE_URL'],
    };
  }

  return {
    ok: true,
    config: {
      apiKey,
      authDomain,
      projectId,
      storageBucket,
      messagingSenderId,
      appId,
      ...(databaseURL ? { databaseURL: databaseURL.replace(/\/$/, '') } : {}),
    },
  };
}

/** Convenience predicate for UI that should only render when configured. */
export function isFirebaseConfigured(): boolean {
  return getFirebaseConfig().ok;
}

/** True when a Realtime Database URL is present, i.e. RTDB is usable. */
export function isRtdbConfigured(): boolean {
  const result = getFirebaseConfig();
  return result.ok && Boolean(result.config.databaseURL);
}
