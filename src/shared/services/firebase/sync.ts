/**
 * Firestore sync, one document per record, scoped to the signed-in account.
 *
 * ## Where the security decisions live
 *
 * Not here. What may be sent, and what a synced field may contain, is decided by
 * `syncPolicy.ts` — a pure, importable module with no Firebase dependency, so it
 * can be tested directly rather than inferred from this file.
 *
 * This module is the IO: Firestore calls, batching, and deletion reconciliation.
 */
// Type-only. The values are reached through `firestore()` below: a single
// static import here would make the entire SDK a static dependency of the
// initial graph, and Vite/Rollup would modulepreload the chunk - putting the
// bytes right back on the critical path that the dynamic client imports were
// meant to keep them off.
import type { Firestore } from 'firebase/firestore';
import { getFirestoreDb } from './client';
import {
  partition,
  sanitise,
  isSingleton,
  isUsableDocId,
  REMOTE_COLLECTIONS,
  SINGLETONS,
  type Partitioned,
} from './syncPolicy';

export {
  LOCAL_ONLY,
  partition,
  isLocalOnly,
  scrubCredentials,
  sanitise,
  isCredentialField,
  tokenizeField,
  isUsableDocId,
  REMOTE_COLLECTIONS,
  SINGLETONS,
  CREDENTIAL_ALLOW,
  REDACTED,
} from './syncPolicy';
export type { LocalOnlyKey, RemoteKey, Partitioned } from './syncPolicy';

/**
 * Loads the Firestore runtime on demand.
 *
 * Cached after the first call so the chunk is fetched once per page load.
 */
let firestoreModule: Promise<typeof import('firebase/firestore')> | null = null;

function firestore(): Promise<typeof import('firebase/firestore')> {
  if (!firestoreModule) firestoreModule = import('firebase/firestore');
  return firestoreModule;
}

/**
 * Stamps a record with both timestamps.
 *
 * `createdAt` is passed in rather than generated, because it must be written
 * exactly once. Generating it on every write made the field mean "last synced
 * at", which is not what it is called and contradicts the profile rule that
 * treats it as immutable.
 *
 * Both are real `Timestamp`s, not strings: the rules read
 * `request.resource.data.createdAt is timestamp`, and a string is denied.
 */
function stamp(
  payload: Record<string, unknown>,
  createdAt: unknown,
  updatedAt: unknown,
): Record<string, unknown> {
  return { ...payload, createdAt, updatedAt };
}

interface PendingWrite {
  collection: string;
  id: string;
  data: Record<string, unknown>;
}

/** Firestore rejects a batch over 500 operations; 400 leaves headroom. */
const CHUNK = 400;

export async function pushSnapshot(
  db: Firestore,
  uid: string,
  snapshot: Record<string, unknown>,
): Promise<{ written: number; removed: number }> {
  const { remote }: Partitioned = partition(snapshot);
  const { collection, deleteDoc, doc, getDocs, writeBatch } = await firestore();
  const { Timestamp } = await firestore();

  const now = Timestamp.now();

  // Existing documents are listed BEFORE writing, for two reasons: it answers
  // "create or update?" so `createdAt` can be preserved, and the same listing
  // drives deletion reconciliation, so this replaces a second round trip rather
  // than adding one.
  const existing = new Map<string, Map<string, unknown>>();
  for (const key of Object.keys(remote)) {
    if (isSingleton(key)) continue;
    const snap = await getDocs(collection(db, 'users', uid, key));
    const byId = new Map<string, unknown>();
    for (const d of snap.docs) byId.set(d.id, (d.data() as Record<string, unknown>).createdAt);
    existing.set(key, byId);
  }

  const writes: PendingWrite[] = [];
  // Ids the local state still has, per collection, for deletion reconciliation.
  const keep = new Map<string, Set<string>>();

  for (const [key, value] of Object.entries(remote)) {
    if (isSingleton(key)) {
      const prior = await getDocs(collection(db, 'users', uid, 'settings'));
      const priorCreatedAt = prior.empty ? undefined : prior.docs[0].data().createdAt;
      writes.push({
        collection: 'settings',
        id: 'current',
        data: stamp(
          sanitise(value) as Record<string, unknown>,
          priorCreatedAt ?? now,
          now,
        ),
      });
      continue;
    }

    if (!Array.isArray(value)) continue;

    const ids = new Set<string>();
    for (const item of value) {
      const record = item as Record<string, unknown>;
      if (!isUsableDocId(record.id)) continue;
      const id = record.id.trim();
      ids.add(id);
      const priorCreatedAt = existing.get(key)?.get(id);
      writes.push({
        collection: key,
        id,
        data: stamp(
          sanitise(record) as Record<string, unknown>,
          // Preserved on update so the field keeps meaning what it says.
          priorCreatedAt ?? now,
          now,
        ),
      });
    }
    keep.set(key, ids);
  }

  for (let i = 0; i < writes.length; i += CHUNK) {
    const batch = writeBatch(db);
    for (const w of writes.slice(i, i + CHUNK)) {
      batch.set(doc(db, 'users', uid, w.collection, w.id), w.data);
    }
    await batch.commit();
  }

  // Reconcile deletions only after every write has landed, so a record cannot be
  // deleted by a later chunk and recreated by an earlier one. Without this, a
  // record deleted on this device reappears from the other one on next pull.
  let removed = 0;
  for (const [collectionName, ids] of keep) {
    const remoteIds = existing.get(collectionName);
    if (!remoteIds) continue;
    for (const remoteId of remoteIds.keys()) {
      if (!ids.has(remoteId)) {
        await deleteDoc(doc(db, 'users', uid, collectionName, remoteId));
        removed += 1;
      }
    }
  }

  return { written: writes.length, removed };
}

/** Pull the remote half, shaped like a store slice. */
export async function pullSnapshot(
  db: Firestore,
  uid: string,
): Promise<Record<string, unknown[]>> {
  const { collection, doc, getDocs } = await firestore();
  const out: Record<string, unknown[]> = {};

  for (const key of REMOTE_COLLECTIONS) {
    const snap = await getDocs(collection(db, 'users', uid, key));
    out[key] = snap.docs.map((d) => {
      const data = { ...d.data() } as Record<string, unknown>;
      // The rules' own stamp, not domain data.
      delete data.createdAt;
      return data;
    });
  }

  const settings = await getDocs(collection(db, 'users', uid, 'settings'));
  if (!settings.empty) {
    const data = { ...settings.docs[0].data() } as Record<string, unknown>;
    delete data.createdAt;
    out.appSettings = [data];
  }

  return out;
}

/** Writes the operator profile once. Safe to call repeatedly. */
export async function pushProfile(
  db: Firestore,
  uid: string,
  profile: { email: string | null; displayName: string | null; photoURL: string | null },
): Promise<void> {
  const { doc, getDoc, setDoc, updateDoc } = await firestore();
  const { Timestamp } = await firestore();

  const ref = doc(db, 'users', uid);
  const fields = {
    uid,
    email: profile.email,
    displayName: profile.displayName,
    photoURL: profile.photoURL,
  };

  // The rules make `createdAt` immutable on update, so it must only ever be
  // sent on create. Sending it unconditionally made every sign-in after the
  // first fail the update path — and because this is awaited inside the pull
  // try-block, that silently skipped the entire pull while reporting success.
  const prior = await getDoc(ref);
  if (prior.exists()) {
    await updateDoc(ref, fields);
  } else {
    await setDoc(ref, { ...fields, createdAt: Timestamp.now() });
  }
}

/* ---- wrappers that resolve the db themselves ----------------------------- */

export async function syncPush(
  uid: string,
  snapshot: Record<string, unknown>,
): Promise<{ written: number; removed: number } | null> {
  const db = await getFirestoreDb();
  if (!db) return null;
  return pushSnapshot(db, uid, snapshot);
}

export async function syncPull(uid: string): Promise<Record<string, unknown[]> | null> {
  const db = await getFirestoreDb();
  if (!db) return null;
  return pullSnapshot(db, uid);
}