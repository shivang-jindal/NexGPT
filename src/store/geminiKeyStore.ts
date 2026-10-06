import { create } from 'zustand';
import { useEffect } from 'react';
import type { GeminiKey } from '@/modules/ai/utils/geminiClient';

const STORAGE_KEY = 'workos::gemini-keys::v1';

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

function load(): GeminiKey[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (k): k is GeminiKey =>
          !!k && typeof k === 'object' && typeof (k as GeminiKey).apiKey === 'string',
      )
      // Keys saved before multi-provider support have no provider field.
      // They are Gemini keys: default them so an existing pool keeps working.
      .map((k) => (k.provider ? k : { ...k, provider: 'gemini' }));
  } catch {
    return [];
  }
}

function save(keys: GeminiKey[], activeKeyId: string | null): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ keys, activeKeyId }));
  } catch {
    /* storage unavailable — keys stay in memory for this session only */
  }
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

  clearAll: () => persist([], null),
  };
});

/**
 * Rehydrates the key pool from localStorage.
 *
 * Mount once from `App`. Failures are non-fatal: the app simply starts with no
 * keys and the sidebar prompts for one.
 */
export function useGeminiKeyPersistence(): void {
  useEffect(() => {
    const keys = load();
    useGeminiKeyStore.setState({ keys, hydrated: true });
  }, []);
}
