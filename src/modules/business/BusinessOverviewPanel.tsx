/**
 * Business overview panel.
 *
 * Extends the dashboard — does not replace it. Every figure shown here is
 * produced by `overviewSelectors` from real store slices. The one thing this
 * app cannot show is sales: there is no order or revenue record, and the panel
 * says so rather than displaying a plausible-looking invented number.
 */
import * as React from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  Boxes,
  CheckCircle2,
  ChevronRight,
  Clock,
  MessageSquare,
  Sparkles,
  TrendingUp,
} from 'lucide-react';
import { Badge } from '@/shared/components/ui';
import { useWorkOSStore } from '@/shared/store/useWorkOSStore';
import { useWorkOSWholesalerStore } from '@/store/workosStore';
import {
  selectBusinessOverview,
  type BusinessOverview,
} from './overviewSelectors';

const KIND_ICON = {
  task: CheckCircle2,
  blocker: AlertTriangle,
  campaign: MessageSquare,
  snapshot: Clock,
} as const;

export const BusinessOverviewPanel: React.FC<{ projectId?: string | null }> = ({ projectId }) => {
  // Individual selectors rather than `useStore()`: subscribing to the whole
  // store re-renders this panel on every unrelated change, including each toast.
  const projects = useWorkOSStore((s) => s.projects);
  const tasks = useWorkOSStore((s) => s.tasks);
  const blockers = useWorkOSStore((s) => s.blockers);
  const findings = useWorkOSStore((s) => s.findings);
  const decisions = useWorkOSStore((s) => s.decisions);
  const insights = useWorkOSStore((s) => s.insights);
  const timelineEvents = useWorkOSStore((s) => s.timelineEvents);
  const stockItems = useWorkOSWholesalerStore((s) => s.stockItems);
  const campaigns = useWorkOSWholesalerStore((s) => s.whatsappCampaigns);
  const messages = useWorkOSWholesalerStore((s) => s.whatsappMessageLogs);

  const overview = React.useMemo<BusinessOverview>(
    () =>
      selectBusinessOverview({
        projects,
        tasks,
        blockers,
        findings,
        decisions: decisions ?? [],
        insights,
        timelineEvents,
        stockItems,
        campaigns,
        messages,
        projectId,
      }),
    [projectId, projects, tasks, blockers, findings, decisions, insights, timelineEvents, stockItems, campaigns, messages],
  );

  const {
    outstanding,
    inventory,
    communications,
    operations,
    sales,
    recentlyCompleted,
    insights: insightCards,
  } = overview;

  return (
    <section className="mt-8 space-y-4" aria-label="Business overview">
      <header>
        <h2 className="section-title">Business overview</h2>
        <p className="mt-1 text-sm text-ink-500">
          Computed from recorded work. Each figure names the records behind it.
        </p>
      </header>

      {/* Outstanding work + operations */}
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="card p-6">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-ink-900">
            <TrendingUp className="h-4 w-4" /> Outstanding work
          </h3>
          <div className="mt-4 grid grid-cols-3 gap-3">
            {[
              outstanding.openTasks,
              outstanding.openBlockers,
              outstanding.openFindings,
            ].map((f) => (
              <div
                key={f.label}
                className="rounded-xl border border-white/10 bg-surface-soft p-3"
                title={`${f.value} record(s): ${f.recordIds.join(', ') || 'none'}`}
              >
                <div className="text-2xl font-bold text-ink-900">{f.value}</div>
                <div className="text-[11px] uppercase tracking-wider text-ink-500">{f.label}</div>
              </div>
            ))}
          </div>
          <p className="mt-3 text-xs text-ink-500">
            Task completion {operations.taskCompletionPct}% of closed tasks ·{' '}
            {operations.campaignsCompleted} campaigns completed · {operations.messagesLogged} messages logged
          </p>
        </div>

        {/* Inventory alerts */}
        <div className="card p-6">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-ink-900">
            <Boxes className="h-4 w-4" /> Inventory alerts
          </h3>
          <p className="mt-1 text-xs text-ink-500">
            {inventory.outOfStock} out of stock · {inventory.lowStock} below minimum
          </p>
          {inventory.alerts.length === 0 ? (
            <p className="mt-4 text-sm text-ink-500">No stock below its minimum.</p>
          ) : (
            <ul className="mt-3 space-y-2">
              {inventory.alerts.slice(0, 5).map((a) => (
                <li
                  key={a.stockItemId}
                  className="flex items-center justify-between rounded-lg border border-white/10 px-3 py-2 text-sm"
                >
                  <span className="truncate text-ink-800">{a.name}</span>
                  <Badge variant={a.severity === 'out' ? 'danger' : 'warning'} size="sm">
                    {a.qty} / min {a.minQty}
                  </Badge>
                </li>
              ))}
            </ul>
          )}
          <Link
            to="/inventory"
            className="mt-3 inline-flex items-center text-xs font-semibold text-brand-500 hover:text-brand-400"
          >
            Open inventory <ChevronRight className="ml-1 h-3 w-3" />
          </Link>
          {inventory.alerts.length > 0 ? (
            <Link
              to="/inventory/restock"
              className="mt-3 ml-4 inline-flex items-center text-xs font-semibold text-brand-500 hover:text-brand-400"
            >
              Queue restock <ChevronRight className="ml-1 h-3 w-3" />
            </Link>
          ) : null}
        </div>
      </div>

      {/* Communications + sales honesty */}
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="card p-6">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-ink-900">
            <MessageSquare className="h-4 w-4" /> Pending customer communications
          </h3>
          <p className="mt-1 text-xs text-ink-500">
            {communications.pending.length} unanswered · {communications.failed} failed sends
          </p>
          {communications.pending.length === 0 ? (
            <p className="mt-4 text-sm text-ink-500">No unanswered inbound messages recorded.</p>
          ) : (
            <ul className="mt-3 space-y-2">
              {communications.pending.slice(0, 5).map((p) => (
                <li key={`${p.phone}-${p.inboundAt}`} className="rounded-lg border border-white/10 p-3">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-medium text-ink-900">{p.name || p.phone}</span>
                    <span className="font-mono text-xs text-ink-500">{p.phone}</span>
                  </div>
                  <p className="mt-1 truncate text-xs text-ink-500">{p.preview}</p>
                </li>
              ))}
            </ul>
          )}
          <Link
            to="/whatsapp/followups"
            className="mt-3 inline-flex items-center text-xs font-semibold text-brand-500 hover:text-brand-400"
          >
            Answer them <ChevronRight className="ml-1 h-3 w-3" />
          </Link>
          <Link
            to="/whatsapp/messages"
            className="mt-3 ml-4 inline-flex items-center text-xs font-semibold text-brand-500 hover:text-brand-400"
          >
            Message log <ChevronRight className="ml-1 h-3 w-3" />
          </Link>
        </div>

        <div className="card p-6">
          <h3 className="text-sm font-semibold text-ink-900">Sales summary</h3>
          <div className="mt-4 rounded-xl border border-dashed border-white/15 bg-white/[0.02] p-4">
            <p className="text-sm font-medium text-ink-900">No sales data source connected</p>
            <p className="mt-1 text-xs leading-relaxed text-ink-500">{sales.reason}</p>
          </div>
        </div>
      </div>

      {/* Recently completed + insights */}
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="card p-6">
          <h3 className="text-sm font-semibold text-ink-900">Recently completed</h3>
          {recentlyCompleted.length === 0 ? (
            <p className="mt-4 text-sm text-ink-500">No completed work recorded yet.</p>
          ) : (
            <ul className="mt-3 space-y-2">
              {recentlyCompleted.map((a) => {
                const Icon = KIND_ICON[a.kind];
                return (
                  <li key={`${a.kind}-${a.id}`} className="flex items-center gap-3 rounded-lg border border-white/10 p-2.5">
                    <Icon className="h-3.5 w-3.5 shrink-0 text-ink-500" />
                    <span className="min-w-0 flex-1 truncate text-sm text-ink-800">{a.title}</span>
                    <span className="text-[11px] text-ink-500">{a.at.slice(0, 10)}</span>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div className="card p-6">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-ink-900">
            <Sparkles className="h-4 w-4" /> AI insights with supporting records
          </h3>
          {insightCards.length === 0 ? (
            <p className="mt-4 text-sm text-ink-500">No insights recorded yet.</p>
          ) : (
            <ul className="mt-3 space-y-2">
              {insightCards.slice(0, 5).map((c) => (
                <li key={c.insight.id} className="rounded-lg border border-white/10 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-sm font-medium text-ink-900">{c.insight.title}</span>
                    <Badge variant={c.hasSupportingRecords ? 'success' : 'muted'} size="sm">
                      {c.hasSupportingRecords ? 'backed' : 'unverified'}
                    </Badge>
                  </div>
                  <p className="mt-1 text-xs text-ink-500">
                    {c.supporting.tasks} tasks · {c.supporting.blockers} blockers ·{' '}
                    {c.supporting.findings} findings · {c.supporting.decisions} decisions
                  </p>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </section>
  );
};
