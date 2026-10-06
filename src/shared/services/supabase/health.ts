/**
 * Connection probe.
 *
 * ## Design constraint: verify reachability without a table
 *
 * The obvious test — `supabase.from('something').select()` — cannot work yet,
 * because no tables exist and RLS would reject the read anyway. Instead this
 * probes the two endpoints that prove the project is live and that the key is
 * accepted, neither of which needs a table:
 *
 *   GET {url}/auth/v1/health   GoTrue liveness. No key required.
 *   GET {url}/rest/v1/         PostgREST root. Returns the OpenAPI document,
 *                              and a 401/403 here means the *key* is bad or
 *                              lacks access — a materially different diagnosis
 *                              from "the network is down".
 *
 * ## Safety
 *
 * - Never returns, logs or echoes any part of the key.
 * - Disabled outside development unless explicitly opted in.
 * - Read-only. The probe is two GETs and changes nothing.
 */

import { getSupabaseConfig, isProbeEnabled } from './env';

export type ProbeOutcome = 'ok' | 'failed' | 'skipped';

export interface ProbeStep {
  readonly name: string;
  readonly outcome: ProbeOutcome;
  /** HTTP status, or null when the request never completed. */
  readonly status: number | null;
  /** Human-readable, safe to show in the UI. Never contains credentials. */
  readonly detail: string;
  readonly ms: number;
}

export interface ProbeResult {
  readonly outcome: ProbeOutcome;
  /** Host only — never the full URL with any embedded credentials. */
  readonly host: string | null;
  readonly steps: readonly ProbeStep[];
  readonly summary: string;
}

const TIMEOUT_MS = 8000;

async function timedFetch(url: string, headers: HeadersInit): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    return await fetch(url, { headers, signal: controller.signal, redirect: 'follow' });
  } finally {
    clearTimeout(timer);
  }
}

function hostOf(url: string): string | null {
  try {
    return new URL(url).host;
  } catch {
    return null;
  }
}

/**
 * Runs the two-step probe. Never throws — a failure is reported as data so the
 * Settings page can render it instead of crashing on a rejected promise.
 */
export async function probeSupabaseConnection(): Promise<ProbeResult> {
  const config = getSupabaseConfig();

  if (!config.ok) {
    return {
      outcome: 'skipped',
      host: null,
      steps: [],
      summary: config.reason,
    };
  }

  if (!isProbeEnabled()) {
    return {
      outcome: 'skipped',
      host: hostOf(config.config.url),
      steps: [],
      summary:
        'The connection probe is disabled outside development. Set VITE_SUPABASE_ENABLE_PROBE=true to run it.',
    };
  }

  const { url, publishableKey } = config.config;
  const steps: ProbeStep[] = [];

  // --- 1. GoTrue liveness -------------------------------------------------
  {
    const started = performance.now();
    try {
      const res = await timedFetch(`${url}/auth/v1/health`, {});
      steps.push({
        name: 'Auth service',
        outcome: res.ok ? 'ok' : 'failed',
        status: res.status,
        detail: res.ok ? 'Reachable and healthy.' : `Responded with HTTP ${res.status}.`,
        ms: Math.round(performance.now() - started),
      });
    } catch (err) {
      steps.push({
        name: 'Auth service',
        outcome: 'failed',
        status: null,
        detail: describe(err),
        ms: Math.round(performance.now() - started),
      });
    }
  }

  // --- 2. PostgREST, which also validates the key -------------------------
  {
    const started = performance.now();
    try {
      const res = await timedFetch(`${url}/rest/v1/`, {
        apikey: publishableKey,
        Authorization: `Bearer ${publishableKey}`,
        Accept: 'application/openapi+json',
      });
      let detail: string;
      if (res.ok) {
        detail = 'Reachable; the project key was accepted.';
      } else if (res.status === 401 || res.status === 403) {
        detail =
          'The project was reached but the key was rejected. Check VITE_SUPABASE_PUBLISHABLE_KEY is the publishable/anon key, not the service-role key.';
      } else {
        detail = `Responded with HTTP ${res.status}.`;
      }
      steps.push({
        name: 'Data API (key check)',
        outcome: res.ok ? 'ok' : 'failed',
        status: res.status,
        detail,
        ms: Math.round(performance.now() - started),
      });
    } catch (err) {
      steps.push({
        name: 'Data API (key check)',
        outcome: 'failed',
        status: null,
        detail: describe(err),
        ms: Math.round(performance.now() - started),
      });
    }
  }

  const allOk = steps.length > 0 && steps.every((s) => s.outcome === 'ok');
  return {
    outcome: allOk ? 'ok' : 'failed',
    host: hostOf(url),
    steps,
    summary: allOk
      ? 'Connected. The project is reachable and the key is accepted.'
      : 'One or more checks failed — see the steps above.',
  };
}

/** Turns a fetch rejection into something a person can act on. */
function describe(err: unknown): string {
  if (err instanceof DOMException && err.name === 'AbortError') {
    return `No response within ${TIMEOUT_MS / 1000}s.`;
  }
  if (err instanceof TypeError) {
    return 'Network error. Check the project URL, your connection, and any firewall or VPN.';
  }
  return err instanceof Error ? err.message : 'Unknown error.';
}
