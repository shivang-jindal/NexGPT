/**
 * Customer follow-up queue.
 *
 * A wholesaler's WhatsApp inbox has one failure mode that costs real money: a
 * customer asks something, nobody answers, and they buy elsewhere. The
 * message log already records both directions, so the queue is derived, not
 * stored: **the latest inbound message per number with no outbound after it**.
 *
 * ## Ranking is honest about what is known
 *
 * There is no sales ledger, so there is no customer value to sort by. What is
 * known is how long the customer has waited and how many messages they sent
 * since the last reply. Those are the sort keys, and an unreachable contact
 * (blocked or opted out) ranks below one that can be answered.
 *
 * ## Drafts never invent facts
 *
 * A draft comes from one of the operator's own templates, with the customer's
 * name filled in. Placeholders the app cannot know - `{{item}}`, `{{price}}` -
 * are left visible and listed in `unfilled`, so the operator fills them rather
 * than sending a confidently wrong number.
 */
import type {
  AudienceContact,
  MessageTemplate,
  WhatsAppMessageLog,
} from '@/shared/types';

export const DEFAULT_RESPONSE_TARGET_HOURS = 24;

const MS_PER_HOUR = 3_600_000;

export interface FollowUpEntry {
  /** The number as it appears in the log, for display. */
  phone: string;
  /** Digits only, for de-duplication and deep links. */
  phoneDigits: string;
  name: string;
  /** Latest inbound body. */
  preview: string;
  inboundAt: string;
  /** Ids of the unanswered inbound messages, oldest first. */
  inboundIds: string[];
  /** Inbound messages since the last outbound one. */
  inboundCount: number;
  waitingHours: number;
  /** Hours past the response target; 0 while still inside it. */
  overdueHours: number;
  isOverdue: boolean;
  contactId?: string;
  tags: string[];
  /** False when the contact is blocked or has opted out. */
  canReply: boolean;
  blocked: boolean;
  optedOut: boolean;
  optedIn: boolean;
  /** Editable starting point, never sent automatically. */
  draft: string;
  templateId?: string;
  /** Placeholders the operator still has to fill in the draft. */
  unfilled: string[];
}

export interface FollowUpOptions {
  now?: Date | string;
  /** Hours after which an unanswered message counts as overdue. */
  targetHours?: number;
}

export interface FollowUpInput {
  messages: readonly WhatsAppMessageLog[];
  contacts?: readonly AudienceContact[];
  templates?: readonly MessageTemplate[];
}

function toMs(value: string | Date | undefined): number {
  if (value === undefined) return NaN;
  const t = value instanceof Date ? value.getTime() : Date.parse(value);
  return Number.isFinite(t) ? t : NaN;
}

function digits(phone: string): string {
  return String(phone).replace(/\D/g, '');
}

/** Group chat ids are not a customer and cannot be answered one-to-one. */
function isGroup(phone: string): boolean {
  return /@g\.us$/i.test(String(phone));
}

function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] || '';
}

/** The name is really a number when it has no letters at all. */
function isRealName(name: string): boolean {
  return /[a-z]/i.test(name);
}

function short(text: string, max = 80): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

/**
 * The contact behind a number.
 *
 * Numbers arrive in several shapes - `+919876543210`, `919876543210`,
 * `919876543210@c.us` - so exact digits are tried first, then a suffix match
 * that requires at least ten shared digits. Anything shorter would match
 * unrelated people.
 */
export function findContact(
  contacts: readonly AudienceContact[],
  phone: string,
): AudienceContact | undefined {
  const d = digits(phone);
  const exact = contacts.find((c) => digits(c.phone) === d);
  if (exact) return exact;
  if (d.length < 10) return undefined;
  return contacts.find((c) => {
    const cd = digits(c.phone);
    return cd.length >= 10 && (cd.endsWith(d) || d.endsWith(cd));
  });
}

/** Compact waiting label: `45m`, `5h`, `3d 4h`. */
export function formatWaiting(hours: number): string {
  if (!Number.isFinite(hours) || hours <= 0) return 'now';
  if (hours < 1) return `${Math.max(1, Math.round(hours * 60))}m`;
  if (hours < 24) return `${Math.round(hours)}h`;
  const days = Math.floor(hours / 24);
  const rest = Math.round(hours % 24);
  return rest ? `${days}d ${rest}h` : `${days}d`;
}

interface Intent {
  test: RegExp;
  category: MessageTemplate['category'];
  words: RegExp;
}

/** What the customer seems to be asking about, from the message itself. */
const INTENTS: Intent[] = [
  {
    test: /price|rate|cost|rupee|₹|discount|quote|how much/i,
    category: 'followup',
    words: /price|rate|quote/i,
  },
  {
    test: /stock|available|availability|quantity|qty|in stock|do you have|have you got|piece|pieces|sets?\b/i,
    category: 'auto_reply',
    words: /stock|available/i,
  },
  {
    test: /order|dispatch|deliver|confirm|invoice|payment/i,
    category: 'transactional',
    words: /order|confirm|dispatch/i,
  },
];

/**
 * Chooses the operator's template that best fits the message.
 *
 * Category match counts most (the operator filed it as a follow-up or an
 * auto-reply for a reason), then a name/content keyword match, then recency.
 * Only active templates are considered.
 */
export function pickTemplate(
  templates: readonly MessageTemplate[],
  preview: string,
): MessageTemplate | undefined {
  const active = templates.filter((t) => t.active);
  if (active.length === 0) return undefined;
  const intent = INTENTS.find((i) => i.test.test(preview));

  const scored = active
    .map((template) => {
      let score = 0;
      if (intent && template.category === intent.category) score += 3;
      if (intent && intent.words.test(`${template.name} ${template.content}`)) score += 2;
      return { template, score };
    })
    .sort(
      (a, b) =>
        b.score - a.score ||
        b.template.updatedAt.localeCompare(a.template.updatedAt),
    );

  return scored[0]?.score > 0 ? scored[0].template : undefined;
}

export interface Draft {
  text: string;
  templateId?: string;
  unfilled: string[];
}

/**
 * Builds the starting reply for one customer.
 *
 * With a matching template the customer's name is substituted and the rest of
 * the placeholders are reported, not guessed. Without one, a short neutral
 * acknowledgement quotes the customer's own message back so it is clear what
 * is being answered.
 */
export function draftReply(
  preview: string,
  contactName: string,
  templates: readonly MessageTemplate[] = [],
): Draft {
  const first = firstName(contactName);
  const realName = isRealName(first);
  const template = pickTemplate(templates, preview);

  if (template) {
    // "Hi there" reads better than "Hi ," when the number has no saved name.
    const text = template.content.replace(/\{\{\s*name\s*\}\}/gi, realName ? first : 'there');
    const unfilled = [
      ...new Set(
        Array.from(text.matchAll(/\{\{\s*([\w.]+)\s*\}\}/g)).map((m) => m[1]),
      ),
    ];
    return { text, templateId: template.id, unfilled };
  }

  const quoted = short(preview, 70);
  const greeting = realName ? `Hi ${first}` : 'Hello';
  const text = `${greeting}, thanks for your message.${quoted ? ` I'm checking on "${quoted}"` : ''} and will get back to you shortly.`;
  return { text, unfilled: [] };
}

/**
 * Builds the queue, one entry per customer, most waiting first.
 *
 * A number is pending when its latest inbound message is newer than its latest
 * outbound one. Group chats are skipped: they are not a customer, and a reply
 * there would go to everyone.
 */
export function buildFollowUpQueue(
  input: FollowUpInput,
  options: FollowUpOptions = {},
): FollowUpEntry[] {
  const nowMs = (() => {
    const t = toMs(options.now ?? new Date());
    return Number.isFinite(t) ? t : Date.now();
  })();
  const targetHours = Math.max(1, options.targetHours ?? DEFAULT_RESPONSE_TARGET_HOURS);

  const byPhone = new Map<string, WhatsAppMessageLog[]>();
  for (const message of input.messages) {
    if (isGroup(message.phone)) continue;
    const key = digits(message.phone) || message.phone;
    const list = byPhone.get(key) ?? [];
    list.push(message);
    byPhone.set(key, list);
  }

  const entries: FollowUpEntry[] = [];
  for (const [key, list] of byPhone) {
    const ordered = [...list].sort(
      (a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id),
    );
    let lastInbound: WhatsAppMessageLog | null = null;
    let lastOutboundAt = '';
    for (const message of ordered) {
      if (message.direction === 'inbound') lastInbound = message;
      else lastOutboundAt = message.createdAt;
    }
    if (!lastInbound || lastInbound.createdAt <= lastOutboundAt) continue;

    // Every inbound message since the last outbound one: the customer may have
    // sent three messages in a row, and that is one conversation, not three.
    const inboundSinceReply = ordered.filter(
      (m) => m.direction === 'inbound' && m.createdAt > lastOutboundAt,
    );

    const contact = findContact(input.contacts ?? [], lastInbound.phone);
    const name = contact?.name || lastInbound.name || lastInbound.phone;
    const inboundMs = toMs(lastInbound.createdAt);
    const waitingHours = Number.isFinite(inboundMs)
      ? Math.max(0, (nowMs - inboundMs) / MS_PER_HOUR)
      : 0;
    const overdueHours = Math.max(0, waitingHours - targetHours);
    const blocked = contact?.blocked === true;
    const optedOut = Boolean(contact?.optedOutAt);
    const draft = draftReply(lastInbound.body, name, input.templates ?? []);

    entries.push({
      phone: lastInbound.phone,
      phoneDigits: key,
      name,
      preview: lastInbound.body,
      inboundAt: lastInbound.createdAt,
      inboundIds: inboundSinceReply.map((m) => m.id),
      inboundCount: inboundSinceReply.length || 1,
      waitingHours,
      overdueHours,
      isOverdue: overdueHours > 0,
      contactId: contact?.id,
      tags: contact?.tags ?? [],
      canReply: !blocked && !optedOut,
      blocked,
      optedOut,
      optedIn: contact?.optedIn === true,
      draft: draft.text,
      templateId: draft.templateId,
      unfilled: draft.unfilled,
    });
  }

  return entries.sort(
    (a, b) =>
      Number(b.canReply) - Number(a.canReply) ||
      b.waitingHours - a.waitingHours ||
      b.inboundCount - a.inboundCount ||
      a.name.localeCompare(b.name),
  );
}

export interface FollowUpSummary {
  total: number;
  overdue: number;
  /** Longest wait in the queue, in hours. */
  oldestHours: number;
  /** Entries a reply can actually reach. */
  reachable: number;
  /** Entries whose draft still has placeholders to fill. */
  needsDetails: number;
}

export function summariseFollowUps(entries: readonly FollowUpEntry[]): FollowUpSummary {
  return {
    total: entries.length,
    overdue: entries.filter((e) => e.isOverdue).length,
    oldestHours: entries.reduce((max, e) => Math.max(max, e.waitingHours), 0),
    reachable: entries.filter((e) => e.canReply).length,
    needsDetails: entries.filter((e) => e.canReply && e.unfilled.length > 0).length,
  };
}
