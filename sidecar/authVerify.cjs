'use strict';

/**
 * Firebase ID token verification.
 *
 * ## Why this exists
 *
 * `POST /api/uploads` used to take the operator's uid from an `x-nexgpt-uid` header.
 * The renderer now sends the real account uid, so the client had no reason to lie —
 * but the sidecar was trusting the client's word for it. "Data is recorded per
 * account" was true by the client's good behaviour rather than enforced anywhere.
 *
 * The renderer now sends its Firebase ID token instead, and this module verifies it:
 * RS256 signature against Google's published certificates, plus `aud`, `iss`, `exp`
 * and a non-empty `sub`. The uid comes from the *verified* claims, never from a
 * header, so it cannot be forged by anything that is not the signed-in operator.
 *
 * ## Why no new dependency
 *
 * Node can do all of this already: global `fetch` for the certificates, and `crypto`
 * for RSA-SHA256 verification. The project ships no JWT library, and adding one for
 * this would be a larger supply-chain surface than the feature warrants.
 *
 * ## Certificate caching
 *
 * Google's certificates are fetched once and cached. On an unknown `kid` the cache
 * is refetched exactly once — that is how a key rotation is handled, and forcing a
 * fetch on every unrecognised token would turn a rotation into a denial of service.
 *
 * ## Failure is not negotiable
 *
 * If a token is present and does not verify, the request is rejected. The caller
 * never falls back to the header once verification is configured, because "the
 * signature was invalid" and "no signature was supplied" must not lead to the same
 * permissive outcome.
 */

const crypto = require('crypto');

/**
 * Google's signing certificates for Firebase ID tokens.
 *
 * Public by design — they are how any client verifies a token, and they contain no
 * secret.
 */
const CERT_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';

/** Signatures expire; re-fetch well before that. */
const CERT_TTL_MS = 60 * 60 * 1000;

/** How much clock skew to tolerate before calling a token expired. */
const CLOCK_SKEW_MS = 30 * 1000;

/** Guards against a pathological token making base64 decode allocate wildly. */
const MAX_TOKEN_BYTES = 8192;

let certCache = new Map();
let certFetchedAt = 0;
let inflight = null;

/**
 * The Firebase project whose tokens we accept, or '' when unset.
 *
 * Deliberately NOT falling back to `VITE_FIREBASE_PROJECT_ID`.
 *
 * Enabling signature verification is a security-relevant mode switch, and the
 * `VITE_` prefix means the value is inlined into the browser bundle. Inferring the
 * switch from it means the mode is changed by something unrelated: a UI config edit,
 * a copied `.env.example`, or a CI placeholder.
 *
 * That last one was not hypothetical. CI writes
 * `VITE_FIREBASE_PROJECT_ID=placeholderproject`, which turned verification on and
 * made every header-only upload test fail with 401. Caught locally by
 * `test-ci-local.mjs` before it reached the runner.
 *
 * The cost is one explicit line in `.env.local`. Worth it for something that decides
 * whether an identity is proven or merely asserted.
 */
function projectId(env = process.env) {
  const value = (env.FIREBASE_PROJECT_ID || '').trim();
  return /^[a-z0-9][a-z0-9-]{2,60}$/.test(value) ? value : '';
}

/** True when tokens can actually be verified. Without a project id, they cannot. */
function verificationEnabled(env = process.env) {
  return Boolean(projectId(env));
}

function base64UrlToBuffer(segment) {
  return Buffer.from(segment.replace(/-/g, '+').replace(/_/g, '/'), 'base64');
}

/**
 * Splits a JWT and returns its parts, or throws.
 *
 * Structure only — nothing here is trusted until `verifyToken` has checked the
 * signature.
 */
function decodeToken(token) {
  if (typeof token !== 'string' || token.length === 0) {
    throw new Error('no token');
  }
  if (token.length > MAX_TOKEN_BYTES) {
    throw new Error('token is implausibly large');
  }
  const parts = token.split('.');
  if (parts.length !== 3) {
    throw new Error('malformed token');
  }
  const [headerPart, payloadPart, signaturePart] = parts;

  let header;
  let payload;
  try {
    header = JSON.parse(base64UrlToBuffer(headerPart).toString('utf8'));
    payload = JSON.parse(base64UrlToBuffer(payloadPart).toString('utf8'));
  } catch {
    throw new Error('token is not valid JSON');
  }

  // The signature is over the original ASCII segments, not the decoded bytes.
  return {
    header,
    payload,
    signature: base64UrlToBuffer(signaturePart),
    signingInput: `${headerPart}.${payloadPart}`,
  };
}

/**
 * Checks the claims that a signature alone does not cover.
 *
 * Split out so it can be tested without a certificate: `aud`/`iss` pin the token to
 * one project, `exp` bounds its life, and `sub` is the uid we actually want.
 */
function validateClaims(payload, { project, now = Date.now() } = {}) {
  if (!payload || typeof payload !== 'object') return 'malformed claims';

  const nowSec = Math.floor(now / 1000);

  if (typeof payload.exp !== 'number') return 'no expiry';
  if (payload.exp + Math.floor(CLOCK_SKEW_MS / 1000) <= nowSec) return 'expired';

  if (typeof payload.iat === 'number' && payload.iat - Math.floor(CLOCK_SKEW_MS / 1000) > nowSec) {
    return 'issued in the future';
  }

  if (project) {
    if (payload.aud !== project) return 'wrong audience';
    if (payload.iss !== `https://securetoken.google.com/${project}`) return 'wrong issuer';
  }

  if (typeof payload.sub !== 'string' || payload.sub.length === 0) return 'no subject';

  return null;
}

/** Fetches the certificate set, at most once concurrently. */
async function fetchCerts({ fetchImpl = fetch, now = Date.now() } = {}) {
  if (inflight) return inflight;

  inflight = (async () => {
    const res = await fetchImpl(CERT_URL, { signal: AbortSignal.timeout(10_000) });
    if (!res.ok) throw new Error(`certificate fetch failed: ${res.status}`);
    const body = await res.json();
    if (!body || typeof body !== 'object') throw new Error('certificate document malformed');

    const next = new Map();
    for (const [kid, cert] of Object.entries(body)) {
      if (typeof cert !== 'string' || cert.length === 0) continue;
      try {
        next.set(kid, crypto.createPublicKey(cert));
      } catch {
        // One unparseable certificate must not discard the rest.
      }
    }
    if (next.size === 0) throw new Error('no usable certificates');

    certCache = next;
    certFetchedAt = now;
    return next;
  })();

  try {
    return await inflight;
  } finally {
    inflight = null;
  }
}

/** Drops the cache. Exposed for tests and for a forced refresh. */
function resetCertCache() {
  certCache = new Map();
  certFetchedAt = 0;
}

/**
 * Verifies a Firebase ID token.
 *
 * Resolves to `{ ok: true, uid, claims }` or `{ ok: false, reason }`. It never
 * throws: an authentication check that can throw becomes an unhandled rejection at
 * the call site, which is worse than a denial.
 */
async function verifyToken(token, options = {}) {
  const { env = process.env, fetchImpl = fetch, now = Date.now() } = options;

  const project = options.project ?? projectId(env);
  if (!project) {
    return { ok: false, reason: 'verification is not configured' };
  }

  let parts;
  try {
    parts = decodeToken(token);
  } catch (err) {
    return { ok: false, reason: err.message };
  }

  const { header, payload, signature, signingInput } = parts;

  if (!header || header.alg !== 'RS256') {
    // Pinning the algorithm is what stops an `alg: none` token being accepted.
    return { ok: false, reason: 'unexpected signing algorithm' };
  }
  if (!header.kid) return { ok: false, reason: 'no key id' };

  const claimError = validateClaims(payload, { project, now });
  if (claimError) return { ok: false, reason: claimError };

  let certs = certCache;
  const fresh = now - certFetchedAt < CERT_TTL_MS;
  if (!fresh || !certs.has(header.kid)) {
    try {
      certs = await fetchCerts({ fetchImpl, now });
    } catch (err) {
      return { ok: false, reason: `certificates unavailable: ${err.message}` };
    }
  }

  const key = certs.get(header.kid);
  if (!key) {
    // A kid we have never seen after a fresh fetch is not a rotation we can serve.
    return { ok: false, reason: 'unknown key id' };
  }

  const valid = crypto.verify(
    'RSA-SHA256',
    Buffer.from(signingInput, 'ascii'),
    key,
    signature,
  );
  if (!valid) return { ok: false, reason: 'signature does not verify' };

  return { ok: true, uid: payload.sub, claims: payload };
}

/**
 * Resolves the operator for an upload request.
 *
 * The uid comes from verified claims. A `x-nexgpt-uid` header is accepted only when
 * verification is not configured — and when it *is* configured and the header
 * disagrees with the token, the request is rejected rather than silently corrected,
 * because a mismatch means the client and the token have drifted apart and that is
 * worth surfacing.
 */
async function resolveOperator(req, options = {}) {
  const env = options.env ?? process.env;

  const header = String(req.get('x-nexgpt-uid') || '').trim();
  const auth = String(req.get('authorization') || '').trim();
  const token = /^bearer\s+/i.test(auth) ? auth.replace(/^bearer\s+/i, '').trim() : '';

  if (!verificationEnabled(env)) {
    // No project configured, so no token could be checked. Preserves the previous
    // behaviour exactly, and is reported as unverified rather than presented as
    // authenticated.
    return { uid: header, verified: false, reason: 'verification not configured' };
  }

  if (!token) {
    return { uid: null, verified: false, reason: 'no bearer token' };
  }

  const result = await verifyToken(token, options);
  if (!result.ok) {
    return { uid: null, verified: false, reason: result.reason };
  }

  if (header && header !== result.uid) {
    return { uid: null, verified: false, reason: 'uid header disagrees with the token' };
  }

  return { uid: result.uid, verified: true, reason: null };
}

module.exports = {
  CERT_URL,
  CERT_TTL_MS,
  MAX_TOKEN_BYTES,
  decodeToken,
  validateClaims,
  verifyToken,
  resolveOperator,
  projectId,
  verificationEnabled,
  fetchCerts,
  resetCertCache,
};