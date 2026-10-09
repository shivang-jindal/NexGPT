/**
 * Screenshot upload client.
 *
 * Screenshots are stored on local disk by the sidecar. This module is the only
 * place the renderer talks to that endpoint.
 *
 * Two deliberate properties:
 *
 * 1. **The server names the file.** This sends bytes and accepts whatever name
 *    comes back. It never builds a filename itself, because a client that can
 *    choose the extension can also choose `.exe`, and a client that can choose
 *    the sequence can overwrite an earlier screenshot. The authority lives in
 *    `sidecar/uploads.cjs` and this side deliberately has no equivalent.
 *
 * 2. **The uid is not yet trustworthy, and that is called out rather than hidden.**
 *    `resolveOperatorUid` prefers a real account id and falls back to a
 *    per-installation id. The server validates the *shape* of the uid but cannot
 *    verify it belongs to the caller until sign-in is enforced server-side. See
 *    the limitations section of SECURITY.md.
 */

import { getStorageScope } from '@/shared/store/storageScope';
import { firebaseIdToken } from '@/shared/services/firebase';

/** Where the renderer finds the sidecar. Loopback only; never a remote host. */
const BACKEND_PORT = Number(import.meta.env.VITE_SIDECAR_PORT || 3199);
const BASE = `http://127.0.0.1:${BACKEND_PORT}`;


/** Key for the per-installation fallback id. Prefixed so it cannot collide. */
const OPERATOR_ID_KEY = 'nexgpt::operator-id';

export interface StoredScreenshot {
  /**
   * Whether the sidecar verified the uid from an ID token.
   *
   * False while the sidecar has no project configured and falls back to the
   * header. Worth surfacing rather than assuming: "filed under your account" and
   * "filed under the account you claimed" are different claims.
   */
  verified: boolean;
  /** Server-assigned filename. This is the only name that exists on disk. */
  name: string;
  size: number;
  /** Server-owned sequence within this operator's stream. */
  seq: number;
  storedAt: string;
}

export class UploadError extends Error {
  readonly status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'UploadError';
    this.status = status;
  }
}

/**
 * The uid sent to the sidecar.
 *
 * Prefers the signed-in Firebase account, taken from the storage scope because
 * that is already the single source of truth for "who is signed in" — the
 * `AuthProvider` sets it on every auth transition.
 *
 * The fallback exists for the unconfigured build, where nobody can sign in. It
 * is a per-installation id, so two installations on one machine still do not
 * share a filename sequence.
 *
 * ## What this does and does not buy
 *
 * The client now sends the account's real uid rather than an arbitrary string,
 * which means the client has no reason to lie and files land under the right
 * namespace. It does NOT make the header trustworthy: the sidecar still accepts
 * whatever it is sent. Verifying it means the sidecar checks the uid against a
 * real session — an ID token the sidecar can verify — which has not been built.
 * Stated in SECURITY.md rather than left to be assumed away.
 */
export function resolveOperatorUid(): string {
  const authed = getStorageScope();
  if (authed) return authed;

  try {
    const existing = localStorage.getItem(OPERATOR_ID_KEY);
    if (existing && /^[A-Za-z0-9_-]{6,128}$/.test(existing)) return existing;

    const fresh = 'local-' + crypto.randomUUID().replace(/-/g, '');
    localStorage.setItem(OPERATOR_ID_KEY, fresh);
    return fresh;
  } catch {
    // Private mode or a locked-down profile. A per-session id keeps uploads
    // working; it just will not be stable across restarts.
    return 'local-' + Math.random().toString(36).slice(2) + Date.now().toString(36);
  }
}

/**
 * Split a display name into given/family for the filename.
 *
 * Split on the LAST space, so "Shivang Kumar Jindal" yields family "Jindal".
 * Single-word names put everything in `given` and leave `family` empty; the
 * server then omits the family segment rather than emitting a doubled
 * underscore.
 */
export function splitOperatorName(fullName: string): { given: string; family: string } {
  const trimmed = (fullName || '').trim();
  if (!trimmed) return { given: '', family: '' };
  const at = trimmed.lastIndexOf(' ');
  if (at === -1) return { given: trimmed, family: '' };
  return { given: trimmed.slice(0, at), family: trimmed.slice(at + 1) };
}

/**
 * Upload one screenshot. Returns the server's record of where it landed.
 *
 * Throws `UploadError` with the server's own message on failure, so the UI can
 * show the operator something actionable instead of "upload failed".
 */
export async function uploadScreenshot(
  file: File | Blob,
  operatorName: string,
): Promise<StoredScreenshot> {
  const uid = resolveOperatorUid();
  const { given, family } = splitOperatorName(operatorName);

  const headers: Record<string, string> = {
    'x-nexgpt-uid': uid,
    'x-nexgpt-given': given,
    'x-nexgpt-family': family,
  };

  // A bearer token when there is a signed-in user to get one from. The sidecar
  // derives the uid from its verified claims, so this is what makes the filename
  // namespace provably the operator's rather than merely claimed to be.
  //
  // Failure here is tolerated rather than fatal: an upload should not stall on a
  // network round trip, and a sidecar with no FIREBASE_PROJECT_ID still accepts the
  // header. A sidecar WITH verification configured will reject it, which is the
  // correct outcome - better a visible refusal than an unverified uid.
  try {
    const token = await firebaseIdToken();
    if (token) headers.Authorization = 'Bearer ' + token;
  } catch {
    /* no token available; the sidecar will decide whether that is acceptable */
  }
  // Set explicitly rather than relying on the Blob's type. The server sniffs
  // magic bytes regardless and ignores this for the extension, but declaring it
  // keeps intermediaries honest.
  if (file.type) headers['Content-Type'] = file.type;

  let res: Response;
  try {
    res = await fetch(`${BASE}/api/uploads`, { method: 'POST', headers, body: file });
  } catch {
    // fetch only rejects on a transport failure — the sidecar is not running or
    // the loopback port is blocked. Distinct from a server-side rejection.
    throw new UploadError(
      'Could not reach the local storage service. Is NexGPT running?',
      0,
    );
  }

  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    /* non-JSON body */
  }

  if (!res.ok) {
    const message =
      body && typeof body === 'object' && 'error' in body && typeof body.error === 'string'
        ? body.error
        : `Upload failed (${res.status}).`;
    throw new UploadError(message, res.status);
  }

  const record = body as Partial<StoredScreenshot> | null;
  if (!record || typeof record.name !== 'string') {
    // A 201 with no usable name would leave the operator with a file they cannot
    // find. Treat it as a failure rather than pretending it succeeded.
    throw new UploadError('Storage did not return a filename.', res.status);
  }

  return {
    name: record.name,
    size: typeof record.size === 'number' ? record.size : file.size,
    seq: typeof record.seq === 'number' ? record.seq : 0,
    storedAt: typeof record.storedAt === 'string' ? record.storedAt : '',
    verified: record.verified === true,
  };
}