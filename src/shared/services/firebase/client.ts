/**
 * Lazy Firebase singletons.
 *
 * ## Why lazy and cached
 *
 * `initializeApp` and `getAuth` are comparatively expensive and each carries
 * internal listeners. Building them at module scope would run them even when
 * Firebase is not configured, and would create several independent auth-state
 * subscriptions if more than one component asked. One cached instance per page
 * load is the documented pattern.
 *
 * ## Why `null` instead of throwing
 *
 * Firebase is optional infrastructure here. With nothing configured the app
 * falls back to local storage and the disk-backed sidecar, so a missing config
 * must degrade rather than take down the bundle. Callers branch on `null`.
 *
 * The cache key is the project id, so editing `.env.local` and reloading cannot
 * hand back an app pointed at the previous project.
 */
import { initializeApp, type FirebaseApp } from 'firebase/app';
import {
  getAuth,
  browserLocalPersistence,
  setPersistence,
  type Auth,
} from 'firebase/auth';
import { getFirestore, type Firestore } from 'firebase/firestore';
import { getDatabase, type Database } from 'firebase/database';
import { getFirebaseConfig } from './config';

let appCache: FirebaseApp | null = null;
let appCacheKey: string | null = null;
let authCache: Auth | null = null;
let firestoreCache: Firestore | null = null;
let rtdbCache: Database | null = null;

/** The initialised Firebase app, or null when unconfigured. */
export function getFirebaseApp(): FirebaseApp | null {
  const result = getFirebaseConfig();
  if (!result.ok) return null;

  const { projectId, apiKey } = result.config;
  const key = `${projectId}:${apiKey}`;
  if (appCache && appCacheKey === key) return appCache;

  appCache = initializeApp(result.config);
  appCacheKey = key;
  return appCache;
}

/**
 * The shared Auth instance, or null when unconfigured.
 *
 * Persistence is forced to local storage. In the packaged app the renderer is
 * served from `http://127.0.0.1:3199`, a real origin, so local storage is both
 * available and durable across restarts - which matters for a desktop app where
 * there is no cookie jar to lean on.
 */
export function getFirebaseAuth(): Auth | null {
  const app = getFirebaseApp();
  if (!app) return null;
  if (authCache) return authCache;

  const auth = getAuth(app);
  // `setPersistence` is async but resolves immediately for localStorage; a
  // failure here would leave the default (also localStorage in this browser
  // context) in place, so it is safe to fire and not await during setup.
  void setPersistence(auth, browserLocalPersistence).catch(() => undefined);
  authCache = auth;
  return auth;
}

/** The shared Firestore instance, or null when unconfigured. */
export function getFirestoreDb(): Firestore | null {
  const app = getFirebaseApp();
  if (!app) return null;
  if (firestoreCache) return firestoreCache;
  firestoreCache = getFirestore(app);
  return firestoreCache;
}

/**
 * The shared Realtime Database instance, or null.
 *
 * Null when no `VITE_FIREBASE_DATABASE_URL` is configured - running an app with
 * Firestore alone is a legitimate configuration.
 */
export function getRtdb(): Database | null {
  const app = getFirebaseApp();
  if (!app) return null;
  const result = getFirebaseConfig();
  if (!result.ok || !result.config.databaseURL) return null;
  if (rtdbCache) return rtdbCache;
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
