/**
 * Google Sign-In.
 *
 * ## Why `signInWithPopup` and not `signInWithRedirect`
 *
 * The redirect flow replaces the whole window with Google's consent screen and
 * relies on `form-action` and cross-frame navigation to get back. Inside an
 * Electron shell that means navigating the main frame away from the app, which
 * is fragile and leaves a window the user cannot control during the handshake.
 *
 * The popup flow opens a child window, posts the result back to the opener, and
 * leaves the app untouched. That required allowing Google's origins in
 * `electron/main.cjs` (`setWindowOpenHandler` + `will-navigate`) and adding
 * `frame-src` to the packaged CSP. Both were previously denying everything,
 * which made authentication silently fail.
 *
 * If the popup is ever blocked (a popup blocker, or an origin missing from the
 * allowlist), `signInWithRedirect` remains wired up as a fallback.
 */
// Only the type is imported eagerly; it erases at compile time. Every value is
// reached through a dynamic import below so the SDK is a separate chunk rather
// than part of the initial bundle.
import type { User, UserCredential } from 'firebase/auth';
import { getFirebaseAuth } from './client';

/** Raised when Firebase is usable but a sign-in attempt failed. */
export class AuthError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AuthError';
  }
}

async function requireAuth() {
  const auth = await getFirebaseAuth();
  if (!auth) {
    throw new AuthError(
      'Firebase is not configured. Add the VITE_FIREBASE_* variables to .env.local and rebuild.',
    );
  }
  return auth;
}

/**
 * Signs in with Google via a popup.
 *
 * `signInWithPopup` rejects if the popup is closed, with
 * `auth/popup-closed-by-user`; that is a user action, not a fault, so it is
 * reported as `null` rather than thrown.
 */
export async function signInWithGoogle(): Promise<User | null> {
  const auth = await requireAuth();
  const { GoogleAuthProvider, signInWithPopup } = await import('firebase/auth');
  const provider = new GoogleAuthProvider();

  // Ask only for what the app actually uses. A narrower scope is both better
  // privacy and a faster consent screen.
  provider.addScope('email');
  provider.addScope('profile');

  try {
    const result: UserCredential = await signInWithPopup(auth, provider);
    return result.user;
  } catch (err) {
    const code = (err as { code?: string })?.code;
    if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
      return null;
    }
    throw new AuthError(describe(err));
  }
}

/**
 * Redirect-based sign-in, used as a fallback when the popup cannot open.
 *
 * Resolves only after the app is reloaded and `completeRedirectSignIn` has run.
 */
export async function signInWithGoogleRedirect(): Promise<void> {
  const auth = await requireAuth();
  const { GoogleAuthProvider, signInWithRedirect } = await import('firebase/auth');
  const provider = new GoogleAuthProvider();
  provider.addScope('email');
  provider.addScope('profile');
  await signInWithRedirect(auth, provider);
}

/**
 * Completes a redirect sign-in.
 *
 * Must be awaited once at startup. Returns null when there was no redirect in
 * progress, which is the normal case.
 */
export async function completeRedirectSignIn(): Promise<User | null> {
  const auth = await getFirebaseAuth();
  if (!auth) return null;
  try {
    const { getRedirectResult } = await import('firebase/auth');
    const result = await getRedirectResult(auth);
    return result?.user ?? null;
  } catch {
    // A stale or replayed redirect result should not block app start.
    return null;
  }
}

/** Signs the current user out. */
export async function signOut(): Promise<void> {
  const auth = await getFirebaseAuth();
  if (!auth) return;
  const { signOut: fbSignOut } = await import('firebase/auth');
  await fbSignOut(auth);
}

/**
 * Subscribes to auth state changes.
 *
 * Returns an unsubscribe function. Callers must invoke it on cleanup, or the
 * listener outlives the component and leaks.
 */
/**
 * Subscribes to auth state changes.
 *
 * Returns a Promise of the unsubscribe function, because the auth instance is
 * now reached asynchronously. Resolving with `() => undefined` when
 * unconfigured keeps the caller's cleanup path uniform rather than making
 * every call site handle a missing unsubscribe.
 */
export async function onAuthChange(
  handler: (user: User | null) => void,
): Promise<() => void> {
  const auth = await getFirebaseAuth();
  if (!auth) {
    // Not configured: report "signed out" once so the UI settles in a known
    // state rather than waiting forever for an event that cannot arrive.
    handler(null);
    return () => undefined;
  }
  const { onAuthStateChanged } = await import('firebase/auth');
  return onAuthStateChanged(auth, handler);
}

/** Firebase's current user, or null. Does not wait for the first resolution. */
export async function currentUser(): Promise<User | null> {
  const auth = await getFirebaseAuth();
  return auth?.currentUser ?? null;
}

/**
 * The current user's ID token, or null when signed out.
 *
 * This is the credential the sidecar verifies to decide whose store an upload
 * belongs to. Resolving it needs the auth instance, so it is async; callers that
 * cannot await should treat the absence of a token as "unverified" rather than
 * blocking on it.
 *
 * Not persisted anywhere. A token is a bearer credential valid for about an hour,
 * and caching one to localStorage would put it in plaintext on disk — the same
 * problem the OS keychain work removed for the AI keys.
 */
export async function firebaseIdToken(): Promise<string | null> {
  // `currentUser` is async because the auth instance is reached through a dynamic
  // import now, so this awaits a client it has not necessarily loaded yet.
  const user = await currentUser();
  if (!user) return null;
  try {
    // No argument: getIdToken() returns the cached copy and only auto-refreshes on
    // expiry. The previous comment claimed it forced a refresh; it did not.
    //
    // A cached token can be stale within an hour - the sidecar rejects anything older -
    // so a long-lived session would start failing uploads. Forcing the refresh makes
    // the intent real at the cost of a network round trip, which is the right trade
    // here because the alternative is a confusing 401 from the upload route.
    return await user.getIdToken(true);
  } catch (err) {
    // A failed refresh is NOT the same as being signed out, but this function's
    // contract is a token or null, and every caller treats null as "no credential".
    // Surfacing the reason here keeps it diagnosable rather than silent.
    console.error('[nexgpt] could not obtain an ID token:', describe(err));
    return null;
  }
}

/**
 * Display name parts, for the screenshot filename convention.
 *
 * Prefers the ID token claims `given_name` / `family_name`, which Google
 * supplies for a real sign-in. Falls back to splitting `displayName`, which
 * is genuinely wrong for single-word names or names written surname-first -
 * hence a fallback rather than the primary source.
 *
 * Async because resolving the token is async. A caller that cannot await should
 * prefer the uid, which needs no name at all.
 */
export async function userNameParts(user: User | null): Promise<{
  given: string;
  family: string;
}> {
  if (!user) return { given: '', family: '' };

  try {
    const claims = (await user.getIdTokenResult()).claims as {
      given_name?: string;
      family_name?: string;
    };
    if (claims.given_name || claims.family_name) {
      return { given: claims.given_name ?? '', family: claims.family_name ?? '' };
    }
  } catch {
    // Fall through to the displayName split below.
  }

  const parts = (user.displayName ?? '').trim().split(/\s+/).filter(Boolean);
  return {
    given: parts[0] ?? '',
    family: parts.slice(1).join(' '),
  };
}

function describe(err: unknown): string {
  const code = (err as { code?: string })?.code;
  switch (code) {
    case 'auth/popup-blocked':
      return 'The sign-in popup was blocked. Fall back to the redirect flow.';
    case 'auth/network-request-failed':
      return 'Network error reaching Google. Check your connection.';
    case 'auth/unauthorized-domain':
      return 'This domain is not authorised for sign-in. Add it under Authentication → Settings → Authorized domains.';
    case 'auth/operation-not-allowed':
      return 'Google sign-in is not enabled. Enable it under Authentication → Sign-in method.';
    case 'auth/popup-closed-by-user':
      return 'Sign-in was cancelled.';
    default:
      return err instanceof Error ? err.message : 'Sign-in failed.';
  }
}
