/**
 * Client for the WhatsApp auto-reply engine in the local sidecar.
 *
 * Every function fails soft with an explicit `{ ok: false, error }` instead of
 * throwing: the backend is optional and a page has to be able to say "not
 * running" without crashing. Nothing here is cached - the engine is the source
 * of truth and the UI refreshes it.
 */
import { backendRequest } from '@/modules/whatsapp/backend';
import type { EngineRule } from './engineRules';

export interface EngineLogEntry {
  id?: string;
  at: string;
  from: string;
  body: string;
  ruleId: string | null;
  ruleName?: string | null;
  matched?: boolean;
  reason?: string;
  reply?: string | null;
  sent: boolean;
  error?: string | null;
  operatorRequired?: boolean;
  stockItemId?: string | null;
  stockItemName?: string | null;
}

export interface EngineState {
  enabled: boolean;
  rules: EngineRule[];
  recent: EngineLogEntry[];
}

export type EngineResult<T> = { ok: true; value: T } | { ok: false; error: string };

function describe(err: unknown): string {
  return err instanceof Error ? err.message : 'The local backend did not respond.';
}

/** Reads the engine's live configuration and its recent decisions. */
export async function readEngine(): Promise<EngineResult<EngineState>> {
  try {
    const value = await backendRequest<EngineState & { ok: boolean }>('/api/auto-reply', {
      timeoutMs: 4000,
    });
    return {
      ok: true,
      value: {
        enabled: Boolean(value.enabled),
        rules: Array.isArray(value.rules) ? (value.rules as EngineRule[]) : [],
        recent: Array.isArray(value.recent) ? value.recent : [],
      },
    };
  } catch (err) {
    return { ok: false, error: describe(err) };
  }
}

/** Replaces the engine's rule set (and optionally its master switch). */
export async function writeEngine(payload: {
  enabled?: boolean;
  rules?: EngineRule[];
}): Promise<EngineResult<{ enabled: boolean; rules: EngineRule[] }>> {
  try {
    const value = await backendRequest<{ ok: boolean; enabled: boolean; rules: EngineRule[] }>(
      '/api/auto-reply',
      { method: 'PUT', body: JSON.stringify(payload), timeoutMs: 8000 },
    );
    return { ok: true, value: { enabled: Boolean(value.enabled), rules: value.rules ?? [] } };
  } catch (err) {
    return { ok: false, error: describe(err) };
  }
}

/** Flips only the master switch, leaving the rules untouched. */
export async function setEngineEnabled(enabled: boolean): Promise<EngineResult<{ enabled: boolean }>> {
  try {
    const value = await backendRequest<{ ok: boolean; enabled: boolean }>('/api/auto-reply/toggle', {
      method: 'POST',
      body: JSON.stringify({ enabled }),
      timeoutMs: 4000,
    });
    return { ok: true, value: { enabled: Boolean(value.enabled) } };
  } catch (err) {
    return { ok: false, error: describe(err) };
  }
}

export interface EnginePreview {
  reply: string | null;
  reason: string;
  rule: { id: string; name: string } | null;
}

/**
 * Dry-runs one message against the engine's current rules. The engine applies
 * no cooldown here because there is no recent-reply history in a dry run.
 */
export async function previewEngine(input: {
  from?: string;
  body: string;
  type?: string;
}): Promise<EngineResult<EnginePreview>> {
  try {
    const value = await backendRequest<EnginePreview & { ok: boolean }>(
      '/api/auto-reply/preview',
      {
        method: 'POST',
        body: JSON.stringify({ from: input.from ?? '', body: input.body, type: input.type ?? 'chat' }),
        timeoutMs: 4000,
      },
    );
    return {
      ok: true,
      value: {
        reply: value.reply ?? null,
        reason: value.reason ?? 'unknown',
        rule: value.rule ? { id: value.rule.id, name: value.rule.name } : null,
      },
    };
  } catch (err) {
    return { ok: false, error: describe(err) };
  }
}

/** Plain-language explanation of a `decide()` reason. */
export function describeEngineReason(reason: string): string {
  switch (reason) {
    case 'matched':
      return 'A rule matched and would reply.';
    case 'catch-all':
      return 'The catch-all rule matched.';
    case 'operator-required':
      return 'A rule matched, but it asks for a human instead of replying.';
    case 'cooldown':
      return 'A rule matched, but this contact was answered recently.';
    case 'no-match':
      return 'No rule matched. The engine stays silent.';
    case 'no-rules':
      return 'The engine has no rules.';
    case 'disabled-globally':
      return 'The engine is switched off.';
    case 'outbound-message':
      return 'This is our own message, so it is never answered.';
    case 'no-reply-text':
      return 'A rule matched but has no reply text.';
    default:
      return `Engine decision: ${reason}.`;
  }
}
