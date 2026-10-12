import { create } from 'zustand';
import { useEffect } from 'react';
import type { GeminiKey } from '@/modules/ai/utils/geminiClient';
import {
  clearSecrets,
  keychainAvailable,
  mergeKeys,
  readSecrets,
  splitKeys,
  usingKeychain,
  writeSecrets,
} from '@/shared/services/secretStore';
import { scopedKey } from '@/shared/store/storageScope';

/**
 * Base key for the AI key pool, namespaced per account.
 *
 * This was a fixed string - `workos::gemini-keys::v1` - shared by every account on the
 * machine. A second operator signing in inherited the first operator's live API keys
 * and could spend their paid quota. Every other persisted store goes through
 * `scopedKey()`; this one did not, and nothing in the codebase noticed.
 *
 * With no signed-in account `scopedKey` returns the base key unchanged, which is the
 * documented behaviour for an unconfigured build.
 */
const STORAGE_KEY_BASE = 'workos::gemini-keys::v1';

const STORAGE_KEY = (): string => scopedKey(STORAGE_KEY_BASE);

const uid = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `key-${Math.random().toString(36).slice(2, 10)}`;

/**
 * Gemini API key pool.
 *
 * Kept in its own store (rather than the general wholesaler slice) because the
 * sidebar reads it on nearly every render and it has a distinct lifecycle:
 * keys get added, retired on quota exhaustion, and revived manually.
 *
 * Keys are stored in this browser's localStorage only. They are never included
 * in exports and never leave the machine except in the `x-goog-api-key` header.
 */
interface GeminiKeyState {
  keys: GeminiKey[];
  /** Index of the key currently preferred. `-1` means "first usable". */
  activeKeyId: string | null;
  hydrated: boolean;
}

interface GeminiKeyActions {
  addKey: (label: string, apiKey: string, provider?: string) => GeminiKey;
  updateKey: (id: string, patch: Partial<GeminiKey>) => void;
  removeKey: (id: string) => void;
  setActiveKey: (id: string) => void;
  /** Marks a key as out of free quota. Called by the client on a 429. */
  markExhausted: (id: string, reason: string) => void;
  /** Clears the exhausted flag so a key can be tried again. */
  reviveKey: (id: string) => void;
  /** Keys eligible to serve a request, in priority order. */
  usableKeys: () => GeminiKey[];
  /** Keys belonging to one provider, in priority order. */
  usableKeysFor: (provider: string) => GeminiKey[];
  /** Providers that currently have at least one key. */
  configuredProviders: () => string[];

  clearAll: () => void;
}

export type GeminiKeyStore = GeminiKeyState & GeminiKeyActions;

interface StoredPool {
  keys: GeminiKey[];
  activeKeyId: string | null;
}

/**
 * Reads the localStorage half: metadata, plus the secrets for a pool written by
 * an earlier version.
 *
 * The old loader required an apiKey string on every record, which meant a
 * migrated pool - whose records deliberately have none - would have come back
 * empty. Records are therefore identified by id, and hasInlineSecrets
 * distinguishes the two shapes.
 */
function loadStored(): StoredPool {
  if (typeof window === 'undefined') return { keys: [], activeKeyId: null };
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY());
    if (!raw) return { keys: [], activeKeyId: null };
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return { keys: [], activeKeyId: null };

    const record = parsed as { keys?: unknown; activeKeyId?: unknown };
    if (!Array.isArray(record.keys)) return { keys: [], activeKeyId: null };

    const keys = record.keys
      .filter(
        (k): k is GeminiKey =>
          !!k && typeof k === 'object' && typeof (k as GeminiKey).id === 'string',
      )
      // Keys saved before multi-provider support have no provider field.
      // They are Gemini keys: default them so an existing pool keeps working.
      .map((k) => ({ ...k, provider: k.provider ?? 'gemini' }) as GeminiKey);

    return {
      keys,
      activeKeyId: typeof record.activeKeyId === 'string' ? record.activeKeyId : null,
    };
  } catch {
    return { keys: [], activeKeyId: null };
  }
}

/** True when this pool still carries plaintext secrets in localStorage. */
function hasInlineSecrets(keys: GeminiKey[]): boolean {
  return keys.some((k) => typeof k.apiKey === 'string' && k.apiKey.length > 0);
}

/**
 * Cached answer to "will the keychain actually take this?".
 *
 * Probed once. Re-asking on every keystroke in the add-key form would mean an
 * IPC round trip per character.
 */
let keychainUsable: boolean | null = null;

/**
 * Persists both halves.
 *
 * With a usable keychain, localStorage receives metadata only. Without one the old
 * plaintext behaviour is kept exactly, because degrading to what existed before
 * beats losing the operator's keys.
 */
function save(keys: GeminiKey[], activeKeyId: string | null): void {
  if (typeof window === 'undefined') return;

  const { metadata, entries } = splitKeys(keys);

  const writeLocal = (withSecrets: boolean) => {
    try {
      window.localStorage.setItem(
        STORAGE_KEY(),
        JSON.stringify({
          keys: withSecrets ? keys : metadata,
          activeKeyId,
        }),
      );
    } catch {
      // Storage unavailable: the keys stay in memory for this session only.
    }
  };

  if (!usingKeychain()) {
    keychainUsable = false;
    writeLocal(true);
    return;
  }

  if (keychainUsable === false) {
    // Probed once and unavailable. Deliberately NOT writing secrets here either:
    // an earlier save may already have put them in localStorage, and writing them
    // again would keep them there indefinitely.
    writeLocal(false);
    return;
  }

  // Fire and forget. In-memory state and the metadata are already correct, so the
  // key works immediately; only the encrypted write is outstanding. If the app is
  // killed first, the key shows as needing re-entry - a far better failure than
  // having written the secret to disk in the clear.
  void writeSecrets(entries).then((ok: boolean) => {
    keychainUsable = ok;
    writeLocal(!ok);
  });
}

export const useGeminiKeyStore = create<GeminiKeyStore>((set, get) => {
  /** Persists after every mutation. */
  const persist = (keys: GeminiKey[], activeKeyId: string | null) => {
    save(keys, activeKeyId);
    set({ keys, activeKeyId });
  };

  return {
    keys: [],
    activeKeyId: null,
    hydrated: false,

    addKey: (label, apiKey, provider = 'gemini') => {
      const trimmed = apiKey.trim();
      const key: GeminiKey = {
        id: uid(),
        label: label.trim() || `Key ${get().keys.length + 1}`,
        apiKey: trimmed,
        provider,
        exhausted: false,
        createdAt: new Date().toISOString(),
        calls: 0,
      };
      const keys = [...get().keys, key];
      persist(keys, get().activeKeyId ?? key.id);
      return key;
    },

    updateKey: (id, patch) => {
      const keys = get().keys.map((k) => (k.id === id ? { ...k, ...patch } : k));
      persist(keys, get().activeKeyId);
    },

    removeKey: (id) => {
      const keys = get().keys.filter((k) => k.id !== id);
      const activeKeyId =
        get().activeKeyId === id ? (keys.find((k) => !k.exhausted)?.id ?? null) : get().activeKeyId;
      persist(keys, activeKeyId);
    },

    setActiveKey: (id) => persist(get().keys, id),

    markExhausted: (id, reason) => {
      const keys = get().keys.map((k) =>
        k.id === id
          ? { ...k, exhausted: true, exhaustedAt: new Date().toISOString(), lastError: reason }
          : k,
      );
      // Move off a dead key so the next request starts on a live one.
      const current = get().activeKeyId;
      const activeKeyId =
        current === id ? (keys.find((k) => !k.exhausted)?.id ?? null) : current;
      persist(keys, activeKeyId);
    },

    reviveKey: (id) => {
      const keys = get().keys.map((k) =>
        k.id === id ? { ...k, exhausted: false, exhaustedAt: undefined, lastError: undefined } : k,
      );
      persist(keys, get().activeKeyId ?? keys.find((k) => !k.exhausted)?.id ?? null);
    },

    usableKeys: () => {
      const { keys, activeKeyId } = get();
      const active = keys.find((k) => k.id === activeKeyId && !k.exhausted);
      if (active) {
        // Active key first, then the rest so rotation still has somewhere to go.
        return [active, ...keys.filter((k) => k.id !== active.id)];
      }
      return keys;
    },

    usableKeysFor: (provider) =>
    get().usableKeys().filter((k) => (k.provider ?? 'gemini') === provider),

  configuredProviders: () => [...new Set(get().keys.map((k) => k.provider ?? 'gemini'))],

  clearAll: () => {
    // The keychain copy has to go too. Removing only the localStorage record
    // would leave the encrypted blob sitting in the profile, which is the one
    // thing "clear all keys" has to mean.
    void clearSecrets();
    persist([], null);
  },
  };
});

/**
 * Rehydrates the key pool, reattaching secrets from the OS keychain.
 *
 * Mount once from `App`. Three shapes are handled, and telling them apart matters:
 *
 * - A plaintext pool from an earlier version. Migrated: secrets go to the keychain,
 *   then the localStorage copy is rewritten without them.
 * - A migrated pool, metadata only. Secrets come back from the keychain.
 * - No keychain available. Everything stays in localStorage, as it always did.
 *
 * Failures are non-fatal throughout. A keychain that refuses, or a blob that will
 * not decrypt, degrades to a pool that renders with keys needing re-entry - not a
 * blank list, and not a thrown error.
 */
export function useGeminiKeyPersistence(): void {
  useEffect(() => {
    let cancelled = false;

    const apply = (keys: GeminiKey[], activeKeyId: string | null) => {
      if (cancelled) return;
      useGeminiKeyStore.setState({ keys, activeKeyId, hydrated: true });
    };

    void (async () => {
      const stored = loadStored();

      // No desktop shell, or no OS encryption behind it: nothing to reattach.
      if (!usingKeychain() || !(await keychainAvailable())) {
        apply(stored.keys, stored.activeKeyId);
        return;
      }

      const entries = await readSecrets();
      if (cancelled) return;

      if (Object.keys(entries).length === 0 && hasInlineSecrets(stored.keys)) {
        // First run with a keychain. save() writes the secrets to the keychain and
        // rewrites the localStorage record without them, which is what actually
        // removes the plaintext from disk.
        save(stored.keys, stored.activeKeyId);
        apply(stored.keys, stored.activeKeyId);
        return;
      }

      apply(mergeKeys(stored.keys as never, entries), stored.activeKeyId);
    })().catch(() => {
      // A keychain call threw in a way its own catch did not cover. An empty pool
      // is recoverable; a splash screen that never resolves is not.
      if (!cancelled) useGeminiKeyStore.setState({ hydrated: true });
    });

    return () => {
      cancelled = true;
    };
  }, []);
}