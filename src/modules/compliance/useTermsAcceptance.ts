/**
 * Per-account terms acceptance state.
 *
 * Reads and writes the acceptance record under the SAME scopedKey used by all
 * other account data, so one operator's consent can never unlock another's
 * session. Every read is validated by `checkAcceptance`; storage errors and
 * malformed values resolve to "not accepted" rather than throwing.
 */
import * as React from 'react';
import { scopedKey } from '@/shared/store/storageScope';
import {
  buildAcceptance,
  checkAcceptance,
  TERMS_VERSION,
  type GateDecision,
} from './terms';

const KEY = 'nexgpt-terms-acceptance';

function readKey(uid: string): string | null {
  try {
    return localStorage.getItem(scopedKey(KEY)) ?? null;
  } catch {
    return null;
  }
}

export interface TermsAcceptanceState {
  decision: GateDecision | null;
  /** True until the first read completes — keeps the gate from flashing. */
  checking: boolean;
  accept: (documentIds: readonly string[]) => boolean;
  revoke: () => void;
}

export function useTermsAcceptance(uid: string | null): TermsAcceptanceState {
  const [raw, setRaw] = React.useState<string | null>(null);
  const [checking, setChecking] = React.useState(true);

  React.useEffect(() => {
    if (!uid) {
      setRaw(null);
      setChecking(false);
      return;
    }
    setChecking(true);
    const next = readKey(uid);
    setRaw(next);
    setChecking(false);

    // A version change while the app is open must immediately revoke access.
    const onStorage = (e: StorageEvent) => {
      // Scoped keys are `${KEY}:u_<uid>`, so the base key is a PREFIX, not a
      // suffix. `endsWith` never matched and revocation in another tab was
      // silently ignored.
      if (e.key && e.key.startsWith(KEY)) setRaw(e.newValue);
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [uid]);

  const decision = React.useMemo(() => (raw === null && checking ? null : checkAcceptance(raw)), [raw, checking]);

  const accept = React.useCallback(
    (documentIds: readonly string[]) => {
      if (!uid) return false;
      const record = buildAcceptance(documentIds);
      const candidate = JSON.stringify(record);
      // Prove our own record passes before persisting it. A build bug here must
      // never write a record that the gate itself would reject.
      if (!checkAcceptance(candidate).proceed) return false;
      try {
        localStorage.setItem(scopedKey(KEY), candidate);
        setRaw(candidate);
        return true;
      } catch {
        return false;
      }
    },
    [uid],
  );

  const revoke = React.useCallback(() => {
    if (!uid) return;
    try {
      localStorage.removeItem(scopedKey(KEY));
    } catch {
      /* storage unavailable */
    }
    setRaw(null);
  }, [uid]);

  return { decision, checking, accept, revoke };
}

export { TERMS_VERSION };
