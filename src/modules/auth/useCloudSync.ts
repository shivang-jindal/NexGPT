import { useEffect, useRef, useState } from 'react';
import { getFirestoreDb } from '@/shared/services/firebase/client';
import {
  pushProfile,
  pushSnapshot,
  pullSnapshot,
} from '@/shared/services/firebase/sync';
import { useAuth } from './authContext';
import { useWorkOSWholesalerStore } from '@/store/workosStore';
import { useWorkOSStore } from '@/shared/store/useWorkOSStore';

/**
 * Keeps Firestore in step with local state for the signed-in account.
 *
 * ## Local-first, not cloud-first
 *
 * Every write goes to localStorage first and is pushed afterwards. The app is
 * usable with the network down, and a failed push never loses the operator's
 * work — it is still on disk and goes up on the next change. Firestore is a
 * second copy, not the system of record.
 *
 * ## Why the pull is applied once, at sign-in
 *
 * Pulling on every change would overwrite local edits the moment two devices
 * diverged, and would fight the operator typing. So the remote state is adopted
 * once when the account is established, and afterwards this hook only pushes.
 *
 * The exception is a genuinely empty local bucket, which happens on a second
 * device: there is nothing to overwrite, so remote wins.
 *
 * ## What is never synced
 *
 * The AI key pool, the WhatsApp pairing session and the local audit log. That is
 * enforced by `partition`, not by this file — see `syncPolicy.ts`. Nothing here
 * filters fields itself, because a second filtering layer would be a second place
 * to get it wrong.
 */

/**
 * Turns a Firebase error into something an operator can act on.
 *
 * The raw errors are accurate and close to useless: `permission-denied` for a
 * genuinely locked database is indistinguishable from one for a malformed write,
 * and neither is visible unless somebody reads the source. In practice
 * `permission-denied` almost always means the rules have not been published.
 */
export function describeSyncError(err: unknown): string {
  const code = (err as { code?: string } | null)?.code;
  switch (code) {
    case 'permission-denied':
      return 'Cloud sync was denied by the database rules. The security rules are probably still locked — publish firestore.rules.';
    case 'unavailable':
      return 'Could not reach the database. Working from local data; it will sync when the connection returns.';
    case 'unauthenticated':
      return 'The sign-in session expired. Sign out and back in to resume syncing.';
    case 'deadline-exceeded':
      return 'The database took too long to respond. Working from local data.';
    default:
      return err instanceof Error
        ? `Cloud sync failed: ${err.message}`
        : 'Cloud sync failed for an unknown reason.';
  }
}

/** How long to wait after the last change before pushing. */
const PUSH_DEBOUNCE_MS = 2500;

/** Action fields are functions and never serialisable; excluded up front. */
function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

export function useCloudSync(): void {
  const { status, user, markSynced } = useAuth();
  const uid = status === 'signed-in' && user ? user.uid : null;

  // The account whose initial pull has already been applied. Without this, a
  // re-render during sign-in could apply the same remote state twice.
  const pulled = useRef<string | null>(null);
  // Mirrors `pulled` as React state so the PUSH effect re-runs once the pull lands.
  //
  // This was the reason nothing was ever uploaded. The push effect's only guard was
  // `pulled.current !== uid`, and it ran in the same commit as the pull effect, which
  // had only reached its first `await` - so `pulled.current` was still null, the
  // effect returned, and its dependency array was `[uid]`, which never changes again
  // while the component is mounted. Setting a ref does not re-render, so the effect
  // was never given another chance. Sync was silently pull-only.
  const [pullComplete, setPullComplete] = useState(false);
  // Suppresses pushes while the pull is being applied, so adopting remote state
  // does not immediately push it back.
  const applyingRemote = useRef(false);
  const timer = useRef<number | null>(null);
  // The Firestore client, resolved once by the pull effect. Type is an import
  // type so the SDK is not pulled into the bundle by this file.
  const dbRef = useRef<import('firebase/firestore').Firestore | null>(null);
  // The most recent sync failure, for diagnostics. Null when healthy.
  const lastSyncError = useRef<string | null>(null);

  /* ---- adopt the account's remote state, once ------------------------- */
  useEffect(() => {
    if (!uid) {
      pulled.current = null;
      return;
    }
    if (pulled.current === uid) return;

    let cancelled = false;

    void (async () => {
      const db = await getFirestoreDb();

      // No Firestore configured: the account is still valid, there is just
      // nothing to sync to. Reported as synced so the UI does not wait forever.
      if (!db) {
        dbRef.current = null;
        pulled.current = uid;
        setPullComplete(true);
        markSynced();
        return;
      }
      // Held for the push subscription, which cannot await.
      dbRef.current = db;

      try {
          await pushProfile(db, uid, {
            email: user?.email ?? null,
            displayName: user?.displayName ?? null,
            photoURL: user?.photoURL ?? null,
          });

          const remote = await pullSnapshot(db, uid);
          if (cancelled || !remote) return;

          applyingRemote.current = true;

          const wholesaler = useWorkOSWholesalerStore.getState();
          // Only adopt when local has nothing for that collection. Overwriting real
          // local work with a stale remote copy would be data loss.
          const wholesalePatch: Record<string, unknown> = {};
          for (const [key, rows] of Object.entries(remote)) {
            if (!Array.isArray(rows) || rows.length === 0) continue;
            const localValue = wholesaler[key as keyof typeof wholesaler];
            const localEmpty =
              Array.isArray(localValue) ? localValue.length === 0 : localValue === undefined;
            if (localEmpty) wholesalePatch[key] = rows;
          }
          if (Object.keys(wholesalePatch).length > 0) {
            useWorkOSWholesalerStore.setState(wholesalePatch as never);
          }

          const projects = useWorkOSStore.getState();
          const remoteProjects = remote.projects;
          if (Array.isArray(remoteProjects) && remoteProjects.length > 0 && projects.projects.length === 0) {
            useWorkOSStore.setState({ projects: remoteProjects as never });
          }

          // Let the local writes flush before the flag is cleared, or the state
          // change above would be seen as an operator edit and pushed back.
          await new Promise((r) => setTimeout(r, 0));
          applyingRemote.current = false;

          pulled.current = uid;

          setPullComplete(true);
          markSynced();
        } catch (err) {
          // The account stays usable on local data — deliberately not a hard
          // failure — but the cause must not be discarded. A rules denial is
          // indistinguishable from success to the caller, which is how a profile
          // write being rejected on every sign-in went unnoticed.
          applyingRemote.current = false;
          pulled.current = uid;
          setPullComplete(true);
          lastSyncError.current = describeSyncError(err);
          // eslint-disable-next-line no-console
          console.error('[nexgpt] cloud sync failed for this account:', lastSyncError.current);
          markSynced();
        }
    })();

    return () => {
      cancelled = true;
    };
  }, [uid, user, markSynced]);

  /* ---- push on change, debounced -------------------------------------- */
  useEffect(() => {
    if (!uid || pulled.current !== uid) return;
    // `dbRef` is resolved by the pull effect above. Re-resolving per tick would
    // re-check configuration on every keystroke for no benefit.
    if (!dbRef.current) return;

    const snapshot = (): Record<string, unknown> => {
      const { stockItems, stockChangeLogs, audienceContacts, audienceLists, whatsappCampaigns,
        whatsappMessageLogs, messageTemplates, automationRules, automationLogs,
        outOfStockPrompts, restockEntries, aiChatSessions, appSettings } = useWorkOSWholesalerStore.getState();
      return {
        stockItems,
        stockChangeLogs,
        audienceContacts,
        audienceLists,
        whatsappCampaigns,
        whatsappMessageLogs,
        messageTemplates,
        automationRules,
        automationLogs,
        outOfStockPrompts,
        restockEntries,
        aiChatSessions,
        appSettings,
        // The project slice syncs from the other store. Passed through so the
        // partition can drop it if it is ever declared local-only.
        projects: useWorkOSStore.getState().projects,
      };
    };

    const schedule = () => {
      if (timer.current !== null) window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => {
        timer.current = null;
        if (applyingRemote.current) return;
        const db = dbRef.current;
        if (!db) return;
        const data = snapshot();
        if (!isPlainObject(data)) return;
        // Fire and forget, but never silently: a failed push means the change is
        // not reaching the cloud. It is retried on the next change and the data is
        // already safe on disk, so this is not fatal — it just has to be visible.
        void pushSnapshot(db, uid, data).catch((err: unknown) => {
          lastSyncError.current = describeSyncError(err);
          // eslint-disable-next-line no-console
          console.error('[nexgpt] sync push failed:', lastSyncError.current);
        });
      }, PUSH_DEBOUNCE_MS);
    };

    const unsubA = useWorkOSWholesalerStore.subscribe(schedule);
    const unsubB = useWorkOSStore.subscribe(schedule);

    return () => {
      if (timer.current !== null) {
        window.clearTimeout(timer.current);
        timer.current = null;
      }
      unsubA();
      unsubB();
    };
  }, [uid, pullComplete]);

  /* ---- flush on the way out ------------------------------------------- */
  /* ---- flush on sign-out ------------------------------------------- */
  useEffect(() => {
    // A pending debounced push would otherwise fire against the signed-out
    // account, or be dropped. Cancelling it here makes the boundary explicit.
    return () => {
      if (timer.current !== null) {
        window.clearTimeout(timer.current);
        timer.current = null;
      }
    };
  }, [uid]);
}