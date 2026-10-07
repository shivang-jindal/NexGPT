/**
 * Replace the eager Firebase singletons with lazily-imported ones.
 *
 * ## The problem
 *
 * The previous version imported `firebase/app`, `firebase/auth`, `firebase/firestore`
 * and `firebase/database` at module scope. Once the sign-in gate started importing
 * this module, Firebase became reachable from the initial render path and was
 * pulled into the vendor chunk — measured at 929 KB raw / 238 KB gzip, up from a
 * 289 KB gzip total. That is a 70% increase in initial payload paid by every
 * operator on every launch, most of whom will not sign in during a given session.
 *
 * "Lazy" in the original comment referred to lazily *initialising* the SDK, which
 * is not the same thing at all: the bytes were still in the initial bundle.
 *
 * ## The fix
 *
 * The SDK modules are reached through `await import(...)`. Bundlers emit them as
 * separate chunks fetched only when a caller actually needs a live client.
 *
 * `getFirebaseConfig()` is untouched and stays eager: it reads `import.meta.env`
 * and pulls in nothing. That is what lets the gate decide whether Firebase is
 * configured *before* deciding whether to pay for it.
 *
 * ## Why the async surface is explicit
 *
 * `getFirebaseApp()` became async, so every caller had to change. That is the
 * point: making the cost visible in the type system means the next person adding
 * a Firebase call cannot accidentally reintroduce a static import.
 */
import type { FirebaseApp } from 'firebase/app';
import type { Auth } from 'firebase/auth';
import type { Firestore } from 'firebase/firestore';
import type { Database } from 'firebase/database';
import { getFirebaseConfig } from './config';

let appCache: FirebaseApp | null = null;
let appCacheKey: string | null = null;
let authCache: Auth | null = null;
let firestoreCache: Firestore | null = null;
let rtdbCache: Database | null = null;

// In-flight loads, so two callers racing do not each pull the chunk.
let appPromise: Promise<FirebaseApp | null> | null = null;

/** The initialised Firebase app, or null when unconfigured. */
export async function getFirebaseApp(): Promise<FirebaseApp | null> {
  const result = getFirebaseConfig();
  if (!result.ok) return null;

  const { projectId, apiKey } = result.config;
  const key = `${projectId}:${apiKey}`;
  if (appCache && appCacheKey === key) return appCache;
  if (appPromise) return appPromise;

  appPromise = (async () => {
    const { initializeApp } = await import('firebase/app');
    const app = initializeApp(result.config);
    appCache = app;
    appCacheKey = key;
    return app;
  })();

  try {
    return await appPromise;
  } finally {
    appPromise = null;
  }
}

/**
 * The shared Auth instance, or null when unconfigured.
 *
 * Persistence is forced to local storage. In the packaged app the renderer is
 * served from `http://127.0.0.1:3199`, a real origin, so local storage is both
 * available and durable across restarts — which matters for a desktop app with
 * no cookie jar to lean on.
 */
export async function getFirebaseAuth(): Promise<Auth | null> {
  if (authCache) return authCache;
  const app = await getFirebaseApp();
  if (!app) return null;

  const { getAuth, browserLocalPersistence, setPersistence } = await import('firebase/auth');
  const auth = getAuth(app);
  // Async, but resolves immediately for localStorage. A failure leaves the
  // default (also localStorage here) in place, so it is safe to fire and forget.
  void setPersistence(auth, browserLocalPersistence).catch(() => undefined);
  authCache = auth;
  return auth;
}

/** The shared Firestore instance, or null when unconfigured. */
export async function getFirestoreDb(): Promise<Firestore | null> {
  if (firestoreCache) return firestoreCache;
  const app = await getFirebaseApp();
  if (!app) return null;

  const { getFirestore } = await import('firebase/firestore');
  firestoreCache = getFirestore(app);
  return firestoreCache;
}

/**
 * The shared Realtime Database instance, or null.
 *
 * Null when no `VITE_FIREBASE_DATABASE_URL` is configured — running on Firestore
 * alone is a legitimate configuration.
 */
export async function getRtdb(): Promise<Database | null> {
  if (rtdbCache) return rtdbCache;
  const result = getFirebaseConfig();
  if (!result.ok || !result.config.databaseURL) return null;

  const app = await getFirebaseApp();
  if (!app) return null;

  const { getDatabase } = await import('firebase/database');
  rtdbCache = getDatabase(app);
  return rtdbCache;
}

/**
 * Drops every cached handle.
 *
 * Used by tests and by any "switch account / reset" action, so the next call
 * rebuilds against the current environment.
 */
export function resetFirebaseClients(): void {
  appCache = null;
  appCacheKey = null;
  authCache = null;
  firestoreCache = null;
  rtdbCache = null;
}