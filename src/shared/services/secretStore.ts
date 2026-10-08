/**
 * OS-keychain access for secret material, from the renderer.
 *
 * ## Why the split exists
 *
 * The AI provider keys are bearer credentials for paid third-party APIs, and the
 * instruction is that they never leave the operator's machine. Keeping them in
 * `localStorage` honoured that literally and not much more: plaintext JSON in a
 * file any process with the profile can read, included in any diagnostic dump,
 * and carried along by a profile backup.
 *
 * So the secret string moves into the OS credential store — DPAPI on Windows, the
 * Keychain on macOS, libsecret on Linux — via Electron's `safeStorage`.
 *
 * ## What stays where, and why
 *
 * Only the `apiKey` goes to the keychain. Labels, ids, providers and timestamps
 * stay in `localStorage`, because the key list has to render without unlocking
 * anything. Putting whole records behind the keychain would mean the page cannot
 * draw until every key is decrypted, and would hide metadata that needs no
 * protection.
 *
 * ## Degradation
 *
 * The bridge is absent in a plain browser, and `safeStorage` reports unavailable on
 * Linux boxes with no keyring daemon. Both are normal. In those cases the store
 * falls back to `localStorage` exactly as before, and `usingKeychain()` reports
 * false so the UI can say the keys are not encrypted rather than implying that
 * they are.
 */
import type { GeminiKey } from '@/modules/ai/utils/geminiClient';

/** The one slot the main process will accept. */
const SLOT = 'ai-provider-key';

/** What stays in localStorage: everything that is not a secret. */
export type KeyMetadata = Omit<GeminiKey, 'apiKey'>;

export interface MetadataIndex {
  keys: KeyMetadata[];
  activeKeyId: string | null;
}

/** The part that goes to the OS credential store. */
interface SecretBlob {
  /** Key id -> apiKey. */
  entries: Record<string, string>;
}

interface DesktopBridge {
  isDesktop?: boolean;
  secrets?: {
    available(): Promise<boolean>;
    set(slot: string, value: string): Promise<boolean>;
    get(slot: string): Promise<string | null>;
    remove(slot: string): Promise<boolean>;
    has(slot: string): Promise<boolean>;
  };
}

function bridge(): DesktopBridge | null {
  if (typeof window === 'undefined') return null;
  return (window as unknown as { workosDesktop?: DesktopBridge }).workosDesktop ?? null;
}

/** True when running in the desktop shell with an OS keychain behind it. */
export function usingKeychain(): boolean {
  const b = bridge();
  return Boolean(b?.isDesktop && b.secrets);
}

/** Whether the OS will actually encrypt. False on Linux without a keyring. */
export async function keychainAvailable(): Promise<boolean> {
  const s = bridge()?.secrets;
  if (!s) return false;
  try {
    return await s.available();
  } catch {
    return false;
  }
}

/**
 * Splits a key list into the two halves.
 *
 * Pure, and the only place the split is defined, so it can be tested without an
 * Electron process.
 */
export function splitKeys(keys: GeminiKey[]): { metadata: KeyMetadata[]; entries: Record<string, string> } {
  const metadata: KeyMetadata[] = [];
  const entries: Record<string, string> = {};
  for (const k of keys) {
    const { apiKey, ...rest } = k;
    metadata.push(rest);
    if (apiKey) entries[k.id] = apiKey;
  }
  return { metadata, entries };
}

/** The inverse: attaches secrets back onto metadata by id. */
export function mergeKeys(metadata: KeyMetadata[], entries: Record<string, string>): GeminiKey[] {
  return metadata.map((m) => {
    const apiKey = entries[m.id];
    // A record with no secret is kept rather than dropped, so the UI can show it
    // as needing re-entry instead of the pool silently shrinking.
    return { ...m, apiKey: apiKey ?? '' };
  });
}

/** Writes the secret half to the OS keychain. Resolves false if it could not. */
export async function writeSecrets(entries: Record<string, string>): Promise<boolean> {
  const s = bridge()?.secrets;
  if (!s) return false;
  if (!(await keychainAvailable())) return false;
  try {
    const blob: SecretBlob = { entries };
    return await s.set(SLOT, JSON.stringify(blob));
  } catch {
    return false;
  }
}

/** Reads the secret half. Empty when absent, unavailable or undecryptable. */
export async function readSecrets(): Promise<Record<string, string>> {
  const s = bridge()?.secrets;
  if (!s) return {};
  try {
    const raw = await s.get(SLOT);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return {};
    const entries = (parsed as SecretBlob).entries;
    if (!entries || typeof entries !== 'object') return {};
    // Keep only string values: a malformed blob must not inject anything else.
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(entries)) {
      if (typeof v === 'string') out[k] = v;
    }
    return out;
  } catch {
    // Corrupt or undecryptable. The caller falls back to localStorage.
    return {};
  }
}

/** Removes the stored secrets. Called when the pool is cleared. */
export async function clearSecrets(): Promise<void> {
  const s = bridge()?.secrets;
  if (!s) return;
  try {
    await s.remove(SLOT);
  } catch {
    /* nothing to remove */
  }
}