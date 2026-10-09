/**
 * Firebase barrel.
 *
 * Mirrors `services/supabase/index.ts` so both backends are reached the same way
 * and a caller can swap one for the other without restructuring imports.
 *
 * Import from here, not from the individual modules: this is the only place
 * that decides what the rest of the app is allowed to see.
 */

export {
  getFirebaseConfig,
  isFirebaseConfigured,
  isRtdbConfigured,
  type FirebasePublicConfig,
  type FirebaseConfigResult,
} from './config';

export {
  getFirebaseApp,
  getFirebaseAuth,
  getFirestoreDb,
  getRtdb,
  resetFirebaseClients,
} from './client';

export {
  signInWithGoogle,
  signInWithGoogleRedirect,
  completeRedirectSignIn,
  signOut,
  onAuthChange,
  currentUser,
  firebaseIdToken,
  userNameParts,
  AuthError,
} from './auth';
