/**
 * Renderer client for the official WhatsApp Business Platform adapter.
 *
 * The token never reaches this module — it lives in the sidecar's server env.
 * Every send passes through the central permissions registry first; a tier-4
 * action cannot reach the network without a recorded approval.
 */
import { checkAction } from '@/modules/business/permissions';

const URL =
  (typeof window !== 'undefined' && window.localStorage.getItem('workos::sidecar-url')) ||
  'http://127.0.0.1:3199';

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${URL}${path}`, {
    ...init,
    headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
  });
  const text = await res.text();
  const body = text ? JSON.parse(text) : {};
  if (!res.ok) throw new Error(body?.error ?? `Official adapter returned HTTP ${res.status}`);
  return body as T;
}

export interface OfficialStatus {
  ok: boolean;
  configured: boolean;
  missing: string[];
  version: string;
  tokenPresent: boolean;
  legacyBridge: string;
}

export interface OfficialTemplate {
  id: string;
  name: string;
  language: string;
  status: string;
  category: string;
  components: unknown[];
}

export function getOfficialStatus(): Promise<OfficialStatus> {
  return call('/api/whatsapp-official/status');
}

export interface DeliveryEvent {
  messageId: string;
  status: string;
  at: string;
  recipient?: string;
  receivedAt?: string;
}

/** Delivery events the sidecar has stored from Meta's webhook. */
export async function fetchDeliveryEvents(since?: string): Promise<DeliveryEvent[]> {
  const q = since ? `?since=${encodeURIComponent(since)}` : '';
  const r = await call<{ events: DeliveryEvent[] }>(`/api/whatsapp-official/events${q}`);
  return r.events ?? [];
}

export async function listOfficialTemplates(): Promise<OfficialTemplate[]> {
  const r = await call<{ templates: OfficialTemplate[] }>('/api/whatsapp-official/templates');
  return r.templates ?? [];
}

export function previewOfficial(template: unknown, values: Record<string, string>) {
  return call<{ parts: string[]; text: string }>('/api/whatsapp-official/preview', {
    method: 'POST',
    body: JSON.stringify({ template, values }),
  });
}

export interface OfficialSendInput {
  to: string;
  templateName: string;
  language?: string;
  /**
   * The template definition, so the sidecar can build Meta's body parameters
   * from `values`. Without it the send goes out with no parameters at all.
   */
  template?: OfficialTemplate;
  values?: Record<string, string>;
  dryRun: boolean;
  /** Must be true and approved through checkAction before calling. */
  approved: boolean;
  idempotencyKey: string;
}

/**
 * Send through the official adapter. Refuses locally if the tier-4 gate has
 * not approved — the sidecar checks again, so the guard is enforced twice.
 */
export async function sendOfficial(input: OfficialSendInput) {
  const gate = checkAction('campaign.send', input.approved);
  if (!gate.allowed) {
    return { ok: false as const, error: gate.reason, needsApproval: gate.needsApproval };
  }
  return call<{ ok: boolean; messageId?: string | null; dryRun?: boolean; idempotent?: boolean; error?: string }>(
    '/api/whatsapp-official/send',
    { method: 'POST', body: JSON.stringify(input) },
  );
}

/**
 * Merge Meta delivery events into the local message log by message id.
 *
 * Returns a NEW array: the previous version mutated the caller's objects in
 * place, so a React component holding the old reference saw no change and a
 * caller comparing before/after saw the same array. Later events win, which is
 * correct because Meta reports sent -> delivered -> read in order.
 */
export function applyDeliveryEvents<T extends { id: string; status: string; messageId?: string }>(
  log: readonly T[],
  events: readonly { messageId: string; status: string; at: string }[],
): T[] {
  const index = new Map<string, number>();
  log.forEach((m, i) => index.set(m.messageId ?? m.id, i));
  const next = [...log];
  for (const e of events) {
    const i = index.get(e.messageId);
    if (i !== undefined) next[i] = { ...next[i], status: e.status };
  }
  return next;
}
