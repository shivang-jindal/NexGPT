import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type { User } from 'firebase/auth';
import {
  isFirebaseConfigured,
  completeRedirectSignIn,
  onAuthChange,
  signInWithGoogle,
  signInWithGoogleRedirect,
  signOut as firebaseSignOut,
} from '@/shared/services/firebase';
import { setStorageScope } from '@/shared/store/storageScope';

/**
 * Sign-in state for the whole app.
 *
 * ## The gate is strict, and that is deliberate
 *
 * Features require an account. There is no local-only bypass. An earlier draft
 * offered one for builds with no Firebase config, on the reasoning that a hard
 * gate would leave such a build permanently unusable. That concern is real, but
 * a bypass quietly defeats the gate it exists to soften, so an unconfigured
 * build instead gets a setup screen naming the exact variables to add. Fixing
 * the configuration is the answer; working around it is not.
 *
 * ## Why `unconfigured` is a state and not a thrown error
 *
 * `VITE_FIREBASE_*` is inlined at build time. If it is absent there is no auth
 * instance at all, so the state listener has nothing to subscribe to. Reporting
 * that explicitly is what stops the UI hanging on a "loading" spinner forever.
 *
 * ## Why `storageScope` is driven from here
 *
 * Both stores persist to a localStorage key derived from the active account, and
 * they read it from a module-level variable rather than React context, because
 * they are called from store subscriptions. The sign-in transition is the only
 * moment that value changes, so it is set here — before any read or write can
 * land under the previous account's key.
 */
export type AuthStatus =
  /** First resolution pending. Nothing has rendered yet. */
  | 'loading'
  /** Firebase works; nobody is signed in. */
  | 'signed-out'
  /** A user is signed in. */
  | 'signed-in'
  /** No `VITE_FIREBASE_*` config. See the note above. */
  | 'unconfigured';

export interface AuthState {
  status: AuthStatus;
  user: User | null;
  /**
   * True while the account's records have not yet been loaded from Firestore.
   *
   * Distinct from `status`: the operator IS signed in, but their data is still
   * only local. Anything reading synced records must treat this as "not ready".
   */
  syncPending: boolean;
  /** Present while a sign-in attempt is in flight. */
  signingIn: boolean;
  /** The last failure, cleared on the next attempt. */
  error: string | null;
}

export interface AuthActions {
  signIn: () => Promise<void>;
  signInFallback: () => Promise<void>;
  signOut: () => Promise<void>;
  /**
   * Re-reads configuration. Reloads, because `import.meta.env` is inlined at
   * build time and nothing can change until the bundle is rebuilt.
   */
  retryConfiguration: () => void;
  /** Called by the sync layer once the account's data has arrived. */
  markSynced: () => void;
}

type AuthContextValue = AuthState & AuthActions;

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>('loading');
  const [user, setUser] = useState<User | null>(null);
  const [syncPending, setSyncPending] = useState(false);
  const [signingIn, setSigningIn] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Guards against a second subscribe if the effect re-runs. Each Firebase
  // listener would otherwise leak.
  const started = useRef(false);
  // Holds the auth-state unsubscribe so cleanup can release it. Declared before
  // the effect that touches it.
  const cleanupRef = useRef<(() => void) | null>(null);
  // A configuration re-check bumps this, re-running detection.
  const [probe, setProbe] = useState(0);

  useEffect(() => {
    // A redirect result must be consumed before the listener settles, or the
    // first paint reports "signed out" for a user who just finished a redirect.
    void completeRedirectSignIn().finally(() => {
      if (!isFirebaseConfigured()) {
        setStatus('unconfigured');
        setUser(null);
        setStorageScope(null);
        // No subscription: there is no auth instance to observe, and creating
        // one would only produce a permanent "loading".
        return;
      }

      // `started` guards against subscribing twice within one run. It is reset by the
      // effect's cleanup, NOT kept forever.
      //
      // It used to be a one-way latch: `retryConfiguration()` bumps `probe`, the
      // effect re-ran, hit `if (started.current) return`, and never re-subscribed.
      // From that point the app had no auth listener at all - sign-in would complete,
      // `signIn()` would set the status optimistically, and then nothing would ever
      // report a subsequent sign-in or sign-out. Retry made the app permanently deaf.
      if (started.current) return;
      started.current = true;
      cleanupRef.current = () => undefined;

      // Signed out, so fall back to the original unscoped keys.
      setStorageScope(null);
      setStatus('signed-out');

      let cancelled = false;

      // Async: the SDK chunk is fetched on demand, so the unsubscribe function is a
      // promise.
      void onAuthChange((next) => {
        // Set BEFORE anything reads or writes, so no record can land under the
        // previous account's key.
        setStorageScope(next ? next.uid : null);
        setUser(next);
        setStatus(next ? 'signed-in' : 'signed-out');
        // A new account starts with unsynced data until the sync layer reports
        // otherwise.
        setSyncPending(Boolean(next));
        setError(null);
      })
        .then((off) => {
          // If the effect was cleaned up while the chunk was in flight, unsubscribe
          // immediately. Dropping the handle on the floor leaked the Firebase listener
          // for the life of the process.
          if (cancelled) {
            off();
            return;
          }
          cleanupRef.current = off;
        })
        .catch((err: unknown) => {
          // Previously unhandled. A failed chunk fetch rejected this promise with
          // nothing listening, so the app sat at "signed out" forever with no message.
          if (cancelled) return;
          started.current = false;
          setError(
            err instanceof Error
              ? `Could not start authentication: ${err.message}`
              : 'Could not start authentication.',
          );
          setStatus('signed-out');
        });

      return () => {
        cancelled = true;
      };
    });

    return () => {
      cleanupRef.current?.();
      cleanupRef.current = null;
      // Release the latch so a retry - or any re-run - can subscribe again.
      started.current = false;
    };
  }, [probe]);

  const actions = useMemo<AuthActions>(
    () => ({
      async signIn() {
        setSigningIn(true);
        setError(null);
        try {
          const result = await signInWithGoogle();
          // A closed popup returns null. That is a user action, not a fault, so
          // it is not surfaced as an error.
          if (result) {
            // The subscription normally reports this too; setting it here means
            // the screen does not wait for a listener round trip.
            setStorageScope(result.uid);
            setUser(result);
            setStatus('signed-in');
            setSyncPending(true);
          }
        } catch (err) {
          setError(err instanceof Error ? err.message : 'Sign-in failed.');
        } finally {
          setSigningIn(false);
        }
      },
      async signInFallback() {
        setSigningIn(true);
        setError(null);
        try {
          // Navigates the window away; the result arrives on the next load via
          // completeRedirectSignIn.
          await signInWithGoogleRedirect();
        } catch (err) {
          setError(err instanceof Error ? err.message : 'Redirect failed.');
          setSigningIn(false);
        }
      },
      async signOut() {
        setError(null);
        try {
          await firebaseSignOut();
          // Return to the unscoped keys so the next operator does not inherit
          // this account's records.
          setStorageScope(null);
          setUser(null);
          setSyncPending(false);
          setStatus('signed-out');
        } catch (err) {
          setError(err instanceof Error ? err.message : 'Sign-out failed.');
        }
      },
      retryConfiguration() {
        setError(null);
        setProbe((p) => p + 1);
      },
      markSynced() {
        setSyncPending(false);
      },
    }),
    [],
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      status,
      user,
      syncPending,
      signingIn,
      error,
      ...actions,
    }),
    [status, user, syncPending, signingIn, error, actions],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
  return ctx;
}

/**
 * The signed-in uid, or null.
 *
 * Sync must key off this and never off a locally generated id: the Firestore
 * rules authorise on `auth.uid`, so a fabricated local id would either write to
 * a path the rules reject, or one another operator could read.
 */
export function useUid(): string | null {
  const { status, user } = useAuth();
  return status === 'signed-in' && user ? user.uid : null;
}