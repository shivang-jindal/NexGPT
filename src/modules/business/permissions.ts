/**
 * Central action-permissions registry.
 *
 * Every consequential operation in NexGPT goes through one classification and
 * one approval gate. The registry is data, not scattered `window.confirm`
 * calls, so a new action cannot quietly skip approval because somebody forgot
 * the dialog on one screen.
 *
 * Tiers:
 *   1. read-only          — no state change, always allowed
 *   2. draft creation     — creates a local record, no external effect
 *   3. reversible change  — local mutation that can be undone
 *   4. external / consequential — leaves the machine or cannot be undone
 *
 * Tier 4 requires explicit approval. Nothing here performs the action; it only
 * decides whether the caller may proceed and records what was decided.
 */
import type { LocalAuditLog } from '@/shared/types';

/* -------------------------------------------------------------------------- */
/* registry                                                                    */
/* -------------------------------------------------------------------------- */

export type ActionTier = 1 | 2 | 3 | 4;

export interface ActionDefinition {
  id: string;
  label: string;
  tier: ActionTier;
  /** Why this tier — shown in the approval prompt. */
  reason: string;
}

const define = (id: string, label: string, tier: ActionTier, reason: string): ActionDefinition => ({
  id,
  label,
  tier,
  reason,
});

export const ACTION_REGISTRY: readonly ActionDefinition[] = [
  // 1 — read-only
  define('overview.view', 'View business overview', 1, 'Reads local records only.'),
  define('inventory.view', 'View inventory', 1, 'Reads local records only.'),
  define('messages.view', 'View message log', 1, 'Reads local records only.'),
  define('insights.view', 'View AI insights', 1, 'Reads locally stored insights.'),

  // 2 — draft creation
  define('project.create', 'Create a project', 2, 'Creates a local record; no external effect.'),
  define('capture.extract', 'Extract from a capture', 2, 'Drafts tasks and requirements locally.'),
  define('campaign.draft', 'Draft a campaign', 2, 'Creates a local draft; sends nothing.'),
  define('template.create', 'Create a message template', 2, 'Local template only; Meta approval is separate.'),
  define('workflow.draft', 'Draft a workflow', 2, 'Creates a local definition; does not run it.'),

  // 3 — reversible changes
  define('task.update', 'Change a task', 3, 'Local mutation; can be undone.'),
  define('stock.adjust', 'Adjust stock quantity', 3, 'Logged local change; reversible from the log.'),
  define('contact.toggleConsent', 'Change contact consent', 3, 'Local consent record; reversible.'),
  define('campaign.dryRun', 'Run a campaign in dry-run', 3, 'Logs recipients; sends nothing.'),
  define('workflow.retry', 'Retry a failed workflow', 3, 'Re-executes from a recorded checkpoint.'),

  // 4 — external or consequential
  define('campaign.send', 'Send a campaign', 4, 'Sends real WhatsApp messages to people.'),
  define('whatsapp.connect', 'Link a WhatsApp account', 4, 'Grants programmatic access to a real account.'),
  define('whatsapp.logout', 'Unlink WhatsApp', 4, 'Destroys the stored session on this machine.'),
  define('workflow.approve', 'Approve an AI-proposed action', 4, 'An AI action executes with no further gate.'),
  define('integration.configure', 'Configure an external integration', 4, 'Changes where data may be sent.'),
];

const BY_ID = new Map(ACTION_REGISTRY.map((a) => [a.id, a]));

export function getAction(id: string): ActionDefinition | undefined {
  return BY_ID.get(id);
}

/** Unknown actions are treated as consequential — fail closed, never open. */
export function classifyAction(id: string): ActionDefinition {
  return (
    BY_ID.get(id) ?? {
      id,
      label: id,
      tier: 4,
      reason: 'Unregistered action — treated as consequential until classified.',
    }
  );
}

export function requiresApproval(id: string): boolean {
  return classifyAction(id).tier === 4;
}

/* -------------------------------------------------------------------------- */
/* tamper-evident activity history                                            */
/* -------------------------------------------------------------------------- */

/**
 * FNV-1a 32-bit, chained across entries. This makes an edit to any earlier
 * entry detectable: recomputing the chain from the changed point will not
 * match the stored hash. It is **tamper-evident, not tamper-proof** — someone
 * with write access could recompute the whole chain. Real non-repudiation
 * needs a server-held signing key, which this local-first app deliberately
 * does not have. The limitation is stated rather than papered over.
 */
export function hashChain(previous: string, payload: string): string {
  let h = 0x811c9dc5;
  const input = `${previous}\u0000${payload}`;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

/**
 * Canonical form of an entry with its own hash removed. The hash must cover
 * every stored field, not just `payload`: the first version hashed `payload`
 * alone while `user`, `entity`, `id` and `createdAt` sat alongside it unchecked,
 * so editing those fields left a "valid" chain. That is not tamper-evident.
 */
function canonical(entry: Omit<ActivityEntry, 'hash'>): string {
  const { hash: _ignored, ...rest } = entry as ActivityEntry;
  void _ignored;
  const e = rest as Omit<ActivityEntry, 'hash'>;
  return JSON.stringify({
    id: e.id,
    entity: e.entity,
    entityId: e.entityId ?? null,
    action: e.action,
    payload: e.payload,
    user: e.user,
    createdAt: e.createdAt,
    prevHash: e.prevHash,
  });
}

export interface ActivityEntry extends LocalAuditLog {
  /** Hash of the previous entry, forming the chain. */
  prevHash: string;
  /** Hash of this entry's content plus prevHash. */
  hash: string;
}

export type ApprovalDecision = 'approved' | 'denied';

export interface ActivityInput {
  actionId: string;
  entity?: LocalAuditLog['entity'];
  entityId?: string;
  decision: ApprovalDecision;
  user: string;
  /** Redacted description — never raw key material. */
  detail?: string;
  createdAt?: string;
}

/** Build one entry against the current head. Does not mutate the chain. */
export function makeEntry(chain: readonly ActivityEntry[], input: ActivityInput): ActivityEntry {
  const prev = chain.length ? chain[chain.length - 1].hash : '0'.repeat(8);
  const action = classifyAction(input.actionId);
  const createdAt = input.createdAt ?? new Date().toISOString();
  const payload = JSON.stringify({
    actionId: action.id,
    tier: action.tier,
    entity: input.entity ?? 'settings',
    entityId: input.entityId ?? null,
    decision: input.decision,
    detail: input.detail ?? '',
    user: input.user,
    createdAt,
  });
  const entry: Omit<ActivityEntry, 'hash'> = {
    id: `${action.id}:${Math.random().toString(36).slice(2, 9)}`,
    entity: input.entity ?? 'settings',
    entityId: input.entityId,
    action: action.id,
    payload,
    user: input.user,
    createdAt,
    prevHash: prev,
  };
  return { ...entry, hash: hashChain(prev, canonical(entry)) };
}

/** Append to a copy — callers own the array and decide where to persist it. */
export function appendActivity(
  chain: readonly ActivityEntry[],
  input: ActivityInput,
): ActivityEntry[] {
  return [...chain, makeEntry(chain, input)];
}

/**
 * Verify every link. Returns the index of the first broken link, or -1 when
 * intact. An empty chain is intact.
 */
export function verifyChain(chain: readonly ActivityEntry[]): number {
  let prev = '0'.repeat(8);
  for (let i = 0; i < chain.length; i++) {
    const e = chain[i];
    if (e.prevHash !== prev) return i;
    if (e.hash !== hashChain(prev, canonical(e))) return i;
    prev = e.hash;
  }
  return -1;
}

/* -------------------------------------------------------------------------- */
/* approval gate                                                              */
/* -------------------------------------------------------------------------- */

export interface GateResult {
  allowed: boolean;
  tier: ActionTier;
  reason: string;
  /** True when the caller must show a confirmation before proceeding. */
  needsApproval: boolean;
}

/** Decide whether an action may proceed; never performs it. */
export function checkAction(id: string, approved: boolean): GateResult {
  const action = classifyAction(id);
  const needsApproval = action.tier === 4;
  return {
    allowed: !needsApproval || approved,
    tier: action.tier,
    reason: action.reason,
    needsApproval,
  };
}
