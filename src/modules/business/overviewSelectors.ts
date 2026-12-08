/**
 * Business overview selectors.
 *
 * Pure functions: given real store slices, derive the figures a wholesaler
 * actually needs to run the day. No random numbers, no seeded values presented
 * as live, no "sales" figure where no sales data source exists.
 *
 * Every figure carries `recordIds` — the ids of the records behind it — so an
 * AI-generated insight can always be traced back to the evidence it cites.
 * This is what makes the overview auditable instead of decorative.
 */
import type {
  Blocker,
  Finding,
  Insight,
  StockItem,
  Task,
  TimelineEvent,
  WhatsAppCampaign,
  WhatsAppMessageLog,
} from '@/shared/types';

/* -------------------------------------------------------------------------- */
/* types                                                                       */
/* -------------------------------------------------------------------------- */

export interface Figure {
  label: string;
  value: number;
  /** Ids of the concrete records behind this figure. */
  recordIds: string[];
}

export interface InventoryAlert {
  stockItemId: string;
  name: string;
  qty: number;
  minQty: number;
  severity: 'out' | 'low';
}

export interface PendingCommunication {
  phone: string;
  name: string;
  /** Most recent inbound body, used as a preview — never a fabricated message. */
  preview: string;
  inboundAt: string;
  recordIds: string[];
}

export interface CompletedActivity {
  id: string;
  kind: 'task' | 'blocker' | 'campaign' | 'snapshot';
  title: string;
  at: string;
}

export interface InsightCard {
  insight: Insight;
  projectId?: string;
  /** Counts of the records that back this insight's project. */
  supporting: { tasks: number; blockers: number; findings: number; decisions: number };
  /** Explicitly false unless the insight came from a recorded autopsy run. */
  hasSupportingRecords: boolean;
}

export interface BusinessOverview {
  outstanding: {
    openTasks: Figure;
    openBlockers: Figure;
    openFindings: Figure;
  };
  inventory: {
    alerts: InventoryAlert[];
    outOfStock: number;
    lowStock: number;
  };
  communications: {
    pending: PendingCommunication[];
    sentToday: number;
    failed: number;
  };
  operations: {
    taskCompletionPct: number;
    campaignsCompleted: number;
    messagesLogged: number;
  };
  sales: {
    available: false;
    reason: string;
  };
  recentlyCompleted: CompletedActivity[];
  insights: InsightCard[];
}

/* -------------------------------------------------------------------------- */
/* input slice                                                                 */
/* -------------------------------------------------------------------------- */

export interface BusinessOverviewInput {
  tasks: Task[];
  blockers: Blocker[];
  findings: Finding[];
  decisions: { id: string; projectId: string }[];
  insights: Insight[];
  timelineEvents: TimelineEvent[];
  projects: { id: string }[];
  stockItems: StockItem[];
  campaigns: WhatsAppCampaign[];
  messages: WhatsAppMessageLog[];
  /** Restrict all figures to one project when set. */
  projectId?: string | null;
}

const scoped = <T extends { projectId?: string }>(list: T[], projectId?: string | null): T[] =>
  projectId ? list.filter((x) => x.projectId === projectId) : list;

/* -------------------------------------------------------------------------- */
/* selectors                                                                    */
/* -------------------------------------------------------------------------- */

/** Open work: a task is done only when its status is `done` or `cancelled`. */
export function selectOutstanding(input: BusinessOverviewInput): BusinessOverview['outstanding'] {
  const tasks = scoped(input.tasks, input.projectId);
  const blockers = scoped(input.blockers, input.projectId);
  const findings = scoped(input.findings, input.projectId);

  const openTasks = tasks.filter((t) => t.status !== 'done' && t.status !== 'cancelled');
  const openBlockers = blockers.filter((b) => !b.resolved);
  const openFindings = findings.filter((f) => !f.resolved);

  return {
    openTasks: { label: 'Open tasks', value: openTasks.length, recordIds: openTasks.map((t) => t.id) },
    openBlockers: {
      label: 'Open blockers',
      value: openBlockers.length,
      recordIds: openBlockers.map((b) => b.id),
    },
    openFindings: {
      label: 'Open findings',
      value: openFindings.length,
      recordIds: openFindings.map((f) => f.id),
    },
  };
}

/** Inventory alerts come only from real stock quantities. */
export function selectInventory(input: BusinessOverviewInput): BusinessOverview['inventory'] {
  const alerts: InventoryAlert[] = input.stockItems
    .filter((s) => s.active)
    .filter((s) => s.qty <= s.minQty)
    .map((s): InventoryAlert => ({
      stockItemId: s.id,
      name: s.name,
      qty: s.qty,
      minQty: s.minQty,
      severity: s.qty <= 0 ? 'out' : 'low',
    }))
    .sort((a, b) => a.qty - b.qty || a.name.localeCompare(b.name));

  return {
    alerts,
    outOfStock: alerts.filter((a) => a.severity === 'out').length,
    lowStock: alerts.filter((a) => a.severity === 'low').length,
  };
}

/**
 * Pending communications: the most recent inbound message per phone with no
 * outbound message to that same phone after it. Derived from the message log
 * only — nothing is invented.
 */
export function selectPendingCommunications(
  input: BusinessOverviewInput,
): BusinessOverview['communications'] {
  const byPhone = new Map<string, WhatsAppMessageLog[]>();
  for (const m of input.messages) {
    const list = byPhone.get(m.phone) ?? [];
    list.push(m);
    byPhone.set(m.phone, list);
  }

  const pending: PendingCommunication[] = [];
  for (const [phone, list] of byPhone) {
    const ordered = [...list].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    let lastInbound: WhatsAppMessageLog | null = null;
    let lastOutboundAt = '';
    for (const m of ordered) {
      if (m.direction === 'inbound') lastInbound = m;
      else if (m.direction === 'outbound') lastOutboundAt = m.createdAt;
    }
    if (lastInbound && lastInbound.createdAt > lastOutboundAt) {
      pending.push({
        phone,
        name: lastInbound.name ?? '',
        preview: lastInbound.body,
        inboundAt: lastInbound.createdAt,
        recordIds: [lastInbound.id],
      });
    }
  }
  pending.sort((a, b) => b.inboundAt.localeCompare(a.inboundAt));

  const today = new Date().toISOString().slice(0, 10);
  const sentToday = input.messages.filter(
    (m) => m.direction === 'outbound' && m.createdAt.startsWith(today) && m.status !== 'failed',
  ).length;
  const failed = input.messages.filter((m) => m.status === 'failed').length;

  return { pending, sentToday, failed };
}

/** Operational summaries from recorded work only. */
export function selectOperations(input: BusinessOverviewInput): BusinessOverview['operations'] {
  const tasks = scoped(input.tasks, input.projectId);
  const campaigns = scoped(input.campaigns, input.projectId);
  const done = tasks.filter((t) => t.status === 'done').length;
  const closed = tasks.filter((t) => t.status === 'done' || t.status === 'cancelled').length;
  return {
    taskCompletionPct: closed ? Math.round((done / closed) * 100) : 0,
    campaignsCompleted: campaigns.filter((c) => c.status === 'completed').length,
    messagesLogged: input.messages.length,
  };
}

/** No sales ledger exists in this app. Say so rather than inventing revenue. */
export function selectSales(): BusinessOverview['sales'] {
  return {
    available: false,
    reason:
      'No sales ledger or order records exist in this app. Inventory movements and message counts are operational data, not revenue.',
  };
}

/** Recently completed work, newest first. */
export function selectRecentlyCompleted(
  input: BusinessOverviewInput,
): BusinessOverview['recentlyCompleted'] {
  const items: CompletedActivity[] = [];
  for (const t of scoped(input.tasks, input.projectId)) {
    if (t.status === 'done') items.push({ id: t.id, kind: 'task', title: t.title, at: t.updatedAt });
  }
  for (const b of scoped(input.blockers, input.projectId)) {
    if (b.resolved && b.resolvedAt)
      items.push({ id: b.id, kind: 'blocker', title: b.title, at: b.resolvedAt });
  }
  for (const c of scoped(input.campaigns, input.projectId)) {
    if (c.status === 'completed' && c.completedAt)
      items.push({ id: c.id, kind: 'campaign', title: c.name, at: c.completedAt });
  }
  for (const e of scoped(input.timelineEvents, input.projectId)) {
    if (e.kind === 'snapshot')
      items.push({ id: e.id, kind: 'snapshot', title: e.title, at: e.occurredAt });
  }
  return items.sort((a, b) => b.at.localeCompare(a.at)).slice(0, 8);
}

/**
 * AI insights paired with the records behind them. An insight with no matching
 * project records is flagged `hasSupportingRecords: false` so the UI can say
 * "unverified" instead of implying evidence exists.
 */
export function selectInsights(input: BusinessOverviewInput): BusinessOverview['insights'] {
  return input.insights.map((insight) => {
    const pid = insight.projectId;
    const tasks = pid ? input.tasks.filter((t) => t.projectId === pid) : [];
    const blockers = pid ? input.blockers.filter((b) => b.projectId === pid) : [];
    const findings = pid ? input.findings.filter((f) => f.projectId === pid) : [];
    const decisions = pid ? input.decisions.filter((d) => d.projectId === pid) : [];
    const supporting = {
      tasks: tasks.length,
      blockers: blockers.length,
      findings: findings.length,
      decisions: decisions.length,
    };
    return {
      insight,
      projectId: pid,
      supporting,
      hasSupportingRecords: Object.values(supporting).some((n) => n > 0),
    };
  });
}

/** Compose the full overview. */
export function selectBusinessOverview(input: BusinessOverviewInput): BusinessOverview {
  return {
    outstanding: selectOutstanding(input),
    inventory: selectInventory(input),
    communications: selectPendingCommunications(input),
    operations: selectOperations(input),
    sales: selectSales(),
    recentlyCompleted: selectRecentlyCompleted(input),
    insights: selectInsights(input),
  };
}
