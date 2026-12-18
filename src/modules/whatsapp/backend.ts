/**
 * Client for the NexGPT backend (the local Node service started by
 * `npm run dev:all`).
 *
 * Two jobs:
 *
 * 1. **Durable storage.** Mirrors a JSON document to disk so data survives
 *    cache clears and browser restarts. Falls back silently â€” the app keeps
 *    working on `localStorage` when the backend is absent.
 * 2. **Terminal access.** Runs allow-listed commands on the operator's behalf
 *    so they never need a terminal. Refuses to do anything until the operator
 *    has explicitly enabled it.
 *
 * Everything fails soft: a missing backend is a normal state, not an error.
 */

const DEFAULT_URL = 'http://127.0.0.1:3199';

function backendUrl(): string {
  if (typeof window === 'undefined') return DEFAULT_URL;
  return window.localStorage.getItem('workos::backend-url') || DEFAULT_URL;
}

/** Points the app at a backend on another host/port. */
export function setBackendUrl(url: string): void {
  if (typeof window === 'undefined') return;
  window.localStorage.setItem('workos::backend-url', url.replace(/\/$/, ''));
}

export function getBackendUrl(): string {
  return backendUrl();
}

const DEFAULT_TIMEOUT = 8000;

export async function backendRequest<T>(
  path: string,
  init?: RequestInit & { timeoutMs?: number },
): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), init?.timeoutMs ?? DEFAULT_TIMEOUT);
  try {
    const res = await fetch(`${backendUrl()}${path}`, {
      ...init,
      signal: controller.signal,
      headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
    });
    const text = await res.text();
    // A crashed sidecar or a proxy can return HTML or a truncated body. Parsing
    // that unguarded surfaced "Unexpected token '<'" instead of the real HTTP
    // status, which is the one thing worth knowing.
    let body: { error?: string; [k: string]: unknown } = {};
    if (text) {
      try {
        body = JSON.parse(text) as typeof body;
      } catch {
        body = { error: text.slice(0, 200) };
      }
    }
    if (!res.ok) throw new Error(body?.error ?? `Backend returned HTTP ${res.status}.`);
    return body as T;
  } finally {
    clearTimeout(timer);
  }
}

/* ------------------------------------------------------------------ */
/* Availability                                                        */
/* ------------------------------------------------------------------ */

export interface BackendStatus {
  available: boolean;
  version?: number;
  dataDir?: string;
  error?: string;
}

/** Probes `/health`. Never throws. */
export async function checkBackend(): Promise<BackendStatus> {
  try {
    const res = await backendRequest<{ ok: boolean; version: number }>('/health', { timeoutMs: 2500 });
    return { available: !!res.ok, version: res.version };
  } catch {
    return { available: false };
  }
}

/* ------------------------------------------------------------------ */
/* Storage                                                             */
/* ------------------------------------------------------------------ */

export interface StoredDoc<T = unknown> {
  key: string;
  data: T | null;
  exists: boolean;
}

export interface StorageEntry {
  key: string;
  bytes: number;
  modifiedAt: string;
}

/** Lists the documents on disk. */
export async function listStorage(): Promise<{ dataDir: string; keys: StorageEntry[] }> {
  return backendRequest('/api/storage');
}

/** Reads one document. Throws if the backend is unreachable. */
export async function readStorage<T>(key: string): Promise<StoredDoc<T>> {
  return backendRequest<StoredDoc<T>>(`/api/storage/${encodeURIComponent(key)}`);
}

/** Writes one document atomically. */
export async function writeStorage(key: string, data: unknown): Promise<{ ok: boolean; bytes: number }> {
  return backendRequest(`/api/storage/${encodeURIComponent(key)}`, {
    method: 'PUT',
    body: JSON.stringify({ data }),
    timeoutMs: 20_000,
  });
}

export async function deleteStorage(key: string): Promise<{ ok: boolean }> {
  return backendRequest(`/api/storage/${encodeURIComponent(key)}`, { method: 'DELETE' });
}

/* ------------------------------------------------------------------ */
/* Terminal                                                            */
/* ------------------------------------------------------------------ */

export interface TerminalConfig {
  enabled: boolean;
  timeoutMs: number;
  allowlist: string[];
  platform: string;
  dataDir: string;
}

export interface RunResult {
  ok: boolean;
  command: string;
  argv: string[];
  code?: number | null;
  stdout?: string;
  stderr?: string;
  error?: string;
}

/** Current consent + allow-list state. */
export async function getTerminalConfig(): Promise<TerminalConfig> {
  return backendRequest<TerminalConfig>('/api/terminal/config');
}

/**
 * Grants or revokes terminal access.
 *
 * Revoking takes effect immediately on the backend, so it is a real off-switch
 * rather than a UI preference.
 */
export async function setTerminalEnabled(enabled: boolean): Promise<{ enabled: boolean }> {
  return backendRequest('/api/terminal/config', {
    method: 'PUT',
    body: JSON.stringify({ enabled }),
  });
}

/**
 * Runs an allow-listed command.
 *
 * `args` must be an array of strings â€” there is no shell, so nothing in the
 * request can chain into a second command.
 */
export async function runCommand(
  command: string,
  args: string[] = [],
): Promise<RunResult> {
  return backendRequest<RunResult>('/api/terminal/run', {
    method: 'POST',
    body: JSON.stringify({ command, args }),
    timeoutMs: 90_000,
  });
}

/* ------------------------------------------------------------------ */
/* Supabase (server-side half)                                          */
/* ------------------------------------------------------------------ */

/**
 * What the backend reports about its own Supabase configuration.
 *
 * Contains no key material â€” the backend deliberately returns booleans and a
 * host only. `serviceKeyKind` is a classification, not a value, so a
 * misconfigured key is visible without ever being echoed.
 */
export interface SupabaseBackendStatus {
  configured: boolean;
  missing: string[];
  host: string | null;
  serviceKeyPresent: boolean;
  serviceKeyKind: 'none' | 'publishable' | 'anon' | 'authenticated' | 'service_role' | 'unknown';
  warning: string | null;
}

/** Backend-side Supabase configuration report. Fails soft. */
export async function getSupabaseBackendStatus(): Promise<SupabaseBackendStatus | null> {
  try {
    return await backendRequest<SupabaseBackendStatus>('/api/supabase/status', { timeoutMs: 5000 });
  } catch {
    // Backend absent or older than this client â€” not an error worth surfacing.
    return null;
  }
}

/* ------------------------------------------------------------------ */
/* WhatsApp (re-exported so callers only need one import)               */
/* ------------------------------------------------------------------ */

export {
  getBridgeStatus,
  isBridgeRunning,
  requestQr,
  logoutBridge,
  sendViaBridge,
  fetchInbound,
  SIDECAR_URL,
  type BridgeStatus,
  type BridgeState,
} from './bridge';

