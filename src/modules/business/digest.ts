/**
 * Daily operations digest.
 *
 * One answer to "what needs me today", assembled only from records that
 * exist: stock levels and movements, the purchase queue, unanswered customer
 * messages, failed sends and operator decisions. It is a view over the same
 * data the screens show - not a second source of truth - and it is exportable
 * because the useful version of this is a summary pasted into a family or
 * staff group, not another dashboard.
 *
 * ## What it refuses to do
 *
 * No revenue, no "profit today", no projected sales. There is no sales ledger
 * in this app, and a digest that invented one number would poison every other
 * number in it. The limits are printed at the end of the export instead.
 */
import type {
  AudienceContact,
  MessageTemplate,
  OutOfStockPromptEvent,
  RestockEntry,
  StockChangeLog,
  StockItem,
  WhatsAppCampaign,
  WhatsAppMessageLog,
} from '@/shared/types';
import { forecastRestock, formatDaysOfCover, DEFAULT_LEAD_TIME_DAYS, type StockForecast } from '@/modules/inventory/forecast';
import { summariseRestock } from '@/modules/inventory/restock';
import {
  buildFollowUpQueue,
  formatWaiting,
  summariseFollowUps,
  DEFAULT_RESPONSE_TARGET_HOURS,
  type FollowUpEntry,
} from '@/modules/whatsapp/followUp';
import { formatMoney } from '@/modules/inventory/inventoryQuery';

export type DigestTone = 'neutral' | 'warning' | 'danger' | 'success';

export interface DigestLine {
  label: string;
  detail?: string;
  tone?: DigestTone;
}

export interface DigestSection {
  id: 'stock' | 'forecast' | 'restock' | 'followups' | 'messages' | 'prompts';
  title: string;
  /** How many records this section is reporting on. */
  count: number;
  lines: DigestLine[];
  /** Shown instead of lines when there is nothing to report. */
  empty: string;
}

export interface DailyDigest {
  /** Local calendar day, `YYYY-MM-DD`. */
  date: string;
  generatedAt: string;
  /** One sentence naming what needs attention. */
  headline: string;
  attentionCount: number;
  sections: DigestSection[];
  /** Things this digest deliberately cannot see. */
  limits: string[];
}

export interface DigestInput {
  now?: Date | string;
  stockItems: readonly StockItem[];
  stockChangeLogs: readonly StockChangeLog[];
  restockEntries: readonly RestockEntry[];
  messages: readonly WhatsAppMessageLog[];
  prompts: readonly OutOfStockPromptEvent[];
  campaigns: readonly WhatsAppCampaign[];
  contacts?: readonly AudienceContact[];
  templates?: readonly MessageTemplate[];
  responseTargetHours?: number;
  leadTimeDays?: number;
}

const MAX_LINES = 5;

function toMs(value: string | Date | undefined): number {
  if (value === undefined) return NaN;
  const t = value instanceof Date ? value.getTime() : Date.parse(value);
  return Number.isFinite(t) ? t : NaN;
}

function localDate(ms: number): string {
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function oneLine(text: string, max = 140): string {
  const clean = String(text).replace(/\s+/g, ' ').trim();
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

function stockSection(items: readonly StockItem[]): DigestSection {
  const active = items.filter((i) => i.active);
  const out = active.filter((i) => i.qty <= 0);
  const low = active.filter((i) => i.qty > 0 && i.qty <= i.minQty);
  const lines: DigestLine[] = [
    ...out.map((i) => ({
      label: `${i.name} is out of stock`,
      detail: `minimum ${i.minQty} ${i.unit}`,
      tone: 'danger' as const,
    })),
    ...low.map((i) => ({
      label: `${i.name}: ${i.qty} ${i.unit} left`,
      detail: `minimum ${i.minQty}`,
      tone: 'warning' as const,
    })),
  ].slice(0, MAX_LINES);

  return {
    id: 'stock',
    title: 'Stock',
    count: out.length + low.length,
    lines,
    empty: 'Nothing is at or below its minimum.',
  };
}

function forecastSection(rows: readonly StockForecast[], leadTimeDays: number): DigestSection {
  const lines: DigestLine[] = rows.slice(0, MAX_LINES).map((r) => ({
    label: `${r.name}: ${r.qty <= 0 ? 'out of stock' : `${formatDaysOfCover(r.daysOfCover)} of stock left`}`,
    detail: `${r.qty} ${r.unit} on hand · ${r.perDay.toFixed(2)}/day from ${plural(r.movements, 'movement')} · ${r.confidence} confidence`,
    tone: r.urgency === 'out' ? 'danger' : r.urgency === 'critical' ? 'warning' : 'neutral',
  }));

  return {
    id: 'forecast',
    title: `Run-out forecast (${leadTimeDays}-day lead time)`,
    count: rows.length,
    lines,
    empty: 'Not enough recorded movement to project a run-out yet.',
  };
}

function restockSection(entries: readonly RestockEntry[], items: readonly StockItem[]): DigestSection {
  const summary = summariseRestock(entries, items);
  const lines: DigestLine[] = [];
  if (summary.needed) {
    lines.push({
      label: `${plural(summary.needed, 'line')} still to order (${summary.unitsNeeded} units)`,
      tone: 'warning',
    });
  }
  if (summary.ordered) {
    lines.push({
      label: `${plural(summary.ordered, 'line')} on order (${summary.unitsOrdered} units)`,
      detail: 'waiting for delivery',
    });
  }
  if (summary.needed || summary.ordered) {
    lines.push({
      label: `Estimated purchase cost ${formatMoney(summary.estimatedCost)}`,
      detail: summary.unpriced
        ? `${plural(summary.unpriced, 'line')} ${summary.unpriced === 1 ? 'has' : 'have'} no cost price, so this is partial`
        : 'at recorded cost prices',
    });
  }
  return {
    id: 'restock',
    title: 'Purchase queue',
    count: summary.needed + summary.ordered,
    lines,
    empty: 'Nothing in the purchase queue.',
  };
}

function followUpSection(queue: readonly FollowUpEntry[], targetHours: number): DigestSection {
  const summary = summariseFollowUps(queue);
  const lines: DigestLine[] = queue.slice(0, MAX_LINES).map((e) => ({
    label: `${e.name} has waited ${formatWaiting(e.waitingHours)}${e.isOverdue ? ' (overdue)' : ''}`,
    detail: oneLine(e.preview, 90),
    tone: e.isOverdue ? 'warning' : 'neutral',
  }));
  return {
    id: 'followups',
    title: `Customer replies (${targetHours}h target)`,
    count: summary.total,
    lines,
    empty: 'No unanswered customer messages.',
  };
}

function messageSection(
  messages: readonly WhatsAppMessageLog[],
  campaigns: readonly WhatsAppCampaign[],
): DigestSection {
  const failed = messages.filter((m) => m.status === 'failed');
  const running = campaigns.filter((c) => c.status === 'running');
  const drafts = campaigns.filter((c) => c.status === 'draft');
  const lines: DigestLine[] = [
    ...failed.slice(0, MAX_LINES).map((m) => ({
      label: `Send failed to ${m.name || m.phone}`,
      detail: oneLine(m.error || m.body, 100),
      tone: 'danger' as const,
    })),
    ...(running.length
      ? [{ label: `${plural(running.length, 'campaign')} running`, tone: 'neutral' as const }]
      : []),
    ...(drafts.length
      ? [{ label: `${plural(drafts.length, 'draft campaign')} not sent yet`, tone: 'neutral' as const }]
      : []),
  ];
  return {
    id: 'messages',
    title: 'Message health',
    count: failed.length + running.length + drafts.length,
    lines,
    empty: 'No failed sends and no campaigns waiting.',
  };
}

function promptSection(prompts: readonly OutOfStockPromptEvent[]): DigestSection {
  const pending = prompts.filter((p) => p.pending);
  return {
    id: 'prompts',
    title: 'Operator decisions',
    count: pending.length,
    lines: pending.slice(0, MAX_LINES).map((p) => ({
      label: `${p.stockItemName}: "${oneLine(p.incomingMessage, 80)}"`,
      detail: `${p.phone} · answer not available, or notify the owner to buy`,
      tone: 'warning',
    })),
    empty: 'No out-of-stock decisions waiting.',
  };
}

/**
 * Composes the digest. Pure: the same input and `now` always produce the same
 * document, which is what makes it testable without a browser.
 */
export function buildDailyDigest(input: DigestInput): DailyDigest {
  const parsed = toMs(input.now ?? new Date());
  const nowMs = Number.isFinite(parsed) ? parsed : Date.now();
  const leadTimeDays = Math.max(1, input.leadTimeDays ?? DEFAULT_LEAD_TIME_DAYS);
  const targetHours = input.responseTargetHours ?? DEFAULT_RESPONSE_TARGET_HOURS;

  // Computed once and shared by the section and the headline, so the two can
  // never disagree about the same day.
  const forecastRows = forecastRestock(
    input.stockItems,
    input.restockEntries,
    input.stockChangeLogs,
    { now: new Date(nowMs), leadTimeDays },
  ).filter((r) => r.urgency !== 'watch');
  const followQueue = buildFollowUpQueue(
    { messages: input.messages, contacts: input.contacts, templates: input.templates },
    { now: new Date(nowMs), targetHours },
  );

  const sections: DigestSection[] = [
    stockSection(input.stockItems),
    forecastSection(forecastRows, leadTimeDays),
    restockSection(input.restockEntries, input.stockItems),
    followUpSection(followQueue, targetHours),
    messageSection(input.messages, input.campaigns),
    promptSection(input.prompts),
  ];

  const byId = (id: DigestSection['id']) => sections.find((s) => s.id === id)!;
  const stock = byId('stock');

  const outCount = input.stockItems.filter((i) => i.active && i.qty <= 0).length;
  const lowCount = stock.count - outCount;
  // `out` is already counted under stock, so only critical/soon are added here.
  const forecastCritical = forecastRows.filter(
    (r) => r.urgency === 'critical' || r.urgency === 'soon',
  ).length;
  const overdue = followQueue.filter((e) => e.isOverdue).length;
  const failed = input.messages.filter((m) => m.status === 'failed').length;
  const pendingPrompts = input.prompts.filter((p) => p.pending).length;

  const attentionCount =
    outCount + lowCount + forecastCritical + overdue + failed + pendingPrompts;

  const parts: string[] = [];
  if (outCount) parts.push(`${plural(outCount, 'item')} out of stock`);
  if (lowCount) parts.push(`${plural(lowCount, 'item')} low`);
  if (forecastCritical) parts.push(`${plural(forecastCritical, 'item')} running out soon`);
  if (overdue) parts.push(`${plural(overdue, 'overdue reply', 'overdue replies')}`);
  if (pendingPrompts) parts.push(`${plural(pendingPrompts, 'decision')} waiting`);
  if (failed) parts.push(`${plural(failed, 'failed send')}`);

  const headline = attentionCount
    ? `${plural(attentionCount, 'thing')} need attention: ${parts.join(' · ')}.`
    : 'Nothing needs attention today.';

  return {
    date: localDate(nowMs),
    generatedAt: new Date(nowMs).toISOString(),
    headline,
    attentionCount,
    sections,
    limits: [
      'No sales, orders or revenue: this app has no sales ledger, so none is shown.',
      'Run-out dates are estimates from recorded stock movements, not demand forecasts.',
      'Messages are only what was logged here; WhatsApp itself is not read.',
    ],
  };
}

/**
 * The shareable form: Markdown, which is readable as plain text and pastes
 * into WhatsApp, email or a notes app without losing structure.
 */
export function digestToMarkdown(digest: DailyDigest): string {
  const out: string[] = [
    `# Daily operations digest — ${digest.date}`,
    '',
    digest.headline,
    '',
  ];

  for (const section of digest.sections) {
    out.push(`## ${section.title}`);
    if (section.lines.length === 0) {
      out.push(`_${section.empty}_`);
    } else {
      for (const line of section.lines) {
        out.push(`- ${line.label}${line.detail ? ` — ${line.detail}` : ''}`);
      }
      if (section.count > section.lines.length) {
        out.push(`- …and ${section.count - section.lines.length} more`);
      }
    }
    out.push('');
  }

  out.push('---', '**What this digest cannot see**');
  for (const limit of digest.limits) out.push(`- ${limit}`);
  out.push('', `_Generated ${digest.generatedAt} from local records._`);
  return out.join('\n');
}
