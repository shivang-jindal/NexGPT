/**
 * Client for the NexGPT WhatsApp bridge (sidecar).
 *
 * The bridge is an optional local Node service (`npm run sidecar`). When it is
 * running, NexGPT gains true programmatic sending; when it is not, the app falls
 * back to `wa.me` click-to-chat links.
 *
 * Everything here fails soft: a missing bridge is a normal state, not an error.
 */

/** Must match `PORT` in `sidecar/server.cjs`. */
export const SIDECAR_URL =
  (typeof window !== 'undefined' && window.localStorage.getItem('workos::sidecar-url')) ||
  'http://127.0.0.1:3199';

export type BridgeState =
  | 'stopped'
  | 'connecting'
  | 'qr'
  | 'authenticated'
  | 'ready'
  | 'disconnected'
  | 'conflict'
  | 'error'
  | 'unavailable';

export interface BridgeStatus {
  state: BridgeState;
  connected: boolean;
  /** Data URL for the pairing QR. Only present while `state === 'qr'`. */
  qr: string | null;
  /** Display name of the linked WhatsApp account. */
  pushName: string | null;
  me: string | null;
  error: string | null;
  sidecar: true;
}

/** How long a single bridge call may take before we give up. */
const TIMEOUT_MS = 8000;

/** Internal helper shared with `transport.ts` for the bulk endpoint. */
export async function call<T>(
  path: string,
  init?: RequestInit & { timeoutMs?: number },
): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), init?.timeoutMs ?? TIMEOUT_MS);
  try {
    const res = await fetch(`${SIDECAR_URL}${path}`, {
      ...init,
      signal: controller.signal,
      headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
    });
    const text = await res.text();
    // Guarded: a half-written or non-JSON response must not surface as a
    // SyntaxError that hides the actual HTTP status.
    let body: { error?: string; [k: string]: unknown } = {};
    if (text) {
      try {
        body = JSON.parse(text) as typeof body;
      } catch {
        body = { error: text.slice(0, 200) };
      }
    }
    if (!res.ok) {
      // Surface the bridge's own message; it is far more useful than the status.
      throw new Error(body?.error ?? `Bridge returned HTTP ${res.status}.`);
    }
    return body as T;
  } finally {
    clearTimeout(timer);
  }
}

/** Probe the bridge. Never throws — an unreachable bridge yields `unavailable`. */
export async function getBridgeStatus(): Promise<BridgeStatus> {
  try {
    return await call<BridgeStatus>('/status');
  } catch {
    return {
      state: 'unavailable',
      connected: false,
      qr: null,
      pushName: null,
      me: null,
      error: null,
      sidecar: true,
    };
  }
}

/** True when the bridge answered — i.e. `npm run sidecar` is running. */
export async function isBridgeRunning(): Promise<boolean> {
  try {
    await call('/health', { timeoutMs: 2500 });
    return true;
  } catch {
    return false;
  }
}

/**
 * Starts (or restarts) the pairing flow and returns the current status.
 *
 * Polled by the Connect page every ~1.5s while a QR is on screen.
 */
export async function requestQr(): Promise<BridgeStatus> {
  try {
    return await call<BridgeStatus>('/qr', { method: 'POST', timeoutMs: 20_000 });
  } catch (err) {
    return {
      state: 'error',
      connected: false,
      qr: null,
      pushName: null,
      me: null,
      error: err instanceof Error ? err.message : 'Could not reach the bridge.',
      sidecar: true,
    };
  }
}

/** Unlinks the device and clears the stored session on disk. */
export async function logoutBridge(): Promise<BridgeStatus> {
  try {
    return await call<BridgeStatus>('/logout', { method: 'POST', timeoutMs: 10_000 });
  } catch (err) {
    return {
      state: 'error',
      connected: false,
      qr: null,
      pushName: null,
      me: null,
      error: err instanceof Error ? err.message : 'Logout failed.',
      sidecar: true,
    };
  }
}

/** Sends one message over the live socket. */
export async function sendViaBridge(
  phone: string,
  message: string,
  options?: { optedIn?: boolean; dryRun?: boolean },
): Promise<{ ok: boolean; id?: string | null; error?: string }> {
  // Consent gate at the bridge layer: never hand a non-opted-in contact to
  // whatsapp-web.js. WhatsApp treats unsolicited messages as a ban-worthy
  // offence — this is the last line of defence before the socket.
  if (options?.optedIn === false) {
    return {
      ok: false,
      error: `${phone} has not opted in to WhatsApp messages.`,
    };
  }

  // Dry-run: never touch the socket.
  if (options?.dryRun === true) {
    return { ok: true };
  }

  try {
    const res = await call<{ ok: boolean; id?: string | null }>('/send', {
      method: 'POST',
      body: JSON.stringify({ to: phone, message }),
      timeoutMs: 20_000,
    });
    return res;
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Send failed.' };
  }
}

/** Reads recent inbound messages the bridge observed while linked. */
export async function fetchInbound(limit = 50): Promise<
  Array<{ id: string | null; from: string; body: string; timestamp: number }>
> {
  try {
    const res = await call<{ messages: Array<{ id: string | null; from: string; body: string; timestamp: number }> }>(
      `/inbound?limit=${limit}`,
      { timeoutMs: 6000 },
    );
    return res.messages ?? [];
  } catch {
    return [];
  }
}

/**
 * Points the app at a bridge on a different host/port.
 *
 * Useful when the sidecar runs on another machine on your LAN.
 */
export function setBridgeUrl(url: string): void {
  if (typeof window === 'undefined') return;
  window.localStorage.setItem('workos::sidecar-url', url.replace(/\/$/, ''));
}
