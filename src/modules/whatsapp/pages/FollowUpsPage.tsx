/**
 * Customer follow-up queue.
 *
 * Built from the message log: every number whose latest inbound message has
 * no outbound after it. The queue ranks by how long the customer has waited
 * and drafts a reply from the operator's own templates.
 *
 * Nothing here sends by itself. "Open WhatsApp" hands a pre-filled message to
 * WhatsApp, and "Log as replied" records that the operator actually answered -
 * the app cannot see what happened inside WhatsApp, so it does not pretend to.
 */
import * as React from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  ArrowDownLeft,
  CheckCheck,
  Copy,
  MessageSquareReply,
  MessagesSquare,
  RefreshCw,
  Search,
  Send,
  ShieldOff,
} from 'lucide-react';
import { Badge, Button, Input, Select, StatCard, Textarea } from '@/shared/components/ui';
import { PageBody, PageHeader, Panel } from '@/shared/components/layout/Page';
import { useWorkOSWholesalerStore } from '@/store/workosStore';
import { sendViaDeepLink } from '../transport';
import { fetchInbound } from '../bridge';
import {
  buildFollowUpQueue,
  formatWaiting,
  summariseFollowUps,
  DEFAULT_RESPONSE_TARGET_HOURS,
} from '../followUp';
import type { WhatsAppMessageLog } from '@/shared/types';

const TARGET_OPTIONS = [12, 24, 48, 72];

const phoneKey = (phone: string) => String(phone).replace(/\D/g, '');

export const FollowUpsPage: React.FC = () => {
  const messages = useWorkOSWholesalerStore((s) => s.whatsappMessageLogs);
  const contacts = useWorkOSWholesalerStore((s) => s.audienceContacts);
  const templates = useWorkOSWholesalerStore((s) => s.messageTemplates);
  const addMessageLog = useWorkOSWholesalerStore((s) => s.addMessageLog);
  const pushToast = useWorkOSWholesalerStore((s) => s.pushToast);

  const [targetHours, setTargetHours] = React.useState(DEFAULT_RESPONSE_TARGET_HOURS);
  const [search, setSearch] = React.useState('');
  const [overdueOnly, setOverdueOnly] = React.useState(false);
  const [drafts, setDrafts] = React.useState<Record<string, string>>({});
  const [bridgeInbound, setBridgeInbound] = React.useState<WhatsAppMessageLog[]>([]);
  const [bridgeLoading, setBridgeLoading] = React.useState(false);

  /**
   * Inbound messages the local bridge saw while this app was closed live in
   * the sidecar's log, not in the store. Merging them means a customer who
   * wrote at 9pm is still waiting at 9am, instead of silently not existing.
   * Fails soft: no backend simply means nothing extra to merge.
   */
  const loadBridgeInbound = React.useCallback(async (notify = false) => {
    setBridgeLoading(true);
    try {
      const rows = await fetchInbound(200);
      const mapped: WhatsAppMessageLog[] = rows
        .filter((r) => !/@g\.us$/i.test(r.from) && Number.isFinite(r.timestamp) && r.timestamp > 0)
        .map((r, i) => ({
          id: `bridge-${r.id ?? `${r.timestamp}-${i}`}`,
          direction: 'inbound' as const,
          phone: r.from.replace(/@c\.us$/i, ''),
          body: r.body,
          status: 'received' as const,
          createdAt: new Date((r.timestamp || 0) * 1000).toISOString(),
        }))
        .filter((m) => !Number.isNaN(Date.parse(m.createdAt)));
      setBridgeInbound(mapped);
      if (notify) {
        pushToast(
          mapped.length
            ? { kind: 'success', title: `Read ${mapped.length} bridge message(s)` }
            : {
                kind: 'info',
                title: 'No bridge messages',
                body: 'The local bridge returned nothing. It may not be running.',
              },
        );
      }
    } finally {
      setBridgeLoading(false);
    }
  }, [pushToast]);

  React.useEffect(() => {
    void loadBridgeInbound();
  }, [loadBridgeInbound]);

  // Deduplicate against the store: the same inbound can be in both places.
  const allMessages = React.useMemo(() => {
    const seen = new Set(messages.map((m) => `${phoneKey(m.phone)}|${m.createdAt}|${m.body}`));
    const extra = bridgeInbound.filter((m) => !seen.has(`${phoneKey(m.phone)}|${m.createdAt}|${m.body}`));
    return extra.length ? [...messages, ...extra] : messages;
  }, [messages, bridgeInbound]);

  const queue = React.useMemo(
    () =>
      buildFollowUpQueue(
        { messages: allMessages, contacts, templates },
        { targetHours },
      ),
    [allMessages, contacts, templates, targetHours],
  );
  const summary = React.useMemo(() => summariseFollowUps(queue), [queue]);

  const q = search.trim().toLowerCase();
  const rows = queue.filter(
    (e) =>
      (!overdueOnly || e.isOverdue) &&
      (!q ||
        e.name.toLowerCase().includes(q) ||
        e.phone.includes(q) ||
        e.preview.toLowerCase().includes(q) ||
        e.tags.some((t) => t.toLowerCase().includes(q))),
  );

  const draftFor = (phone: string, fallback: string) => drafts[phone] ?? fallback;

  const setDraft = (phone: string, value: string) =>
    setDrafts((prev) => ({ ...prev, [phone]: value }));

  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      pushToast({ kind: 'success', title: 'Draft copied' });
    } catch {
      pushToast({
        kind: 'error',
        title: 'Could not copy',
        body: 'The clipboard is not available here. Select the text and copy it manually.',
      });
    }
  };

  const openInWhatsApp = (phone: string, text: string, canReply: boolean) => {
    const result = sendViaDeepLink(phone, text, { optedIn: canReply });
    if (result.ok) {
      pushToast({
        kind: 'info',
        title: 'WhatsApp opened',
        body: 'Tap send there, then record it here with “Log as replied”.',
      });
    } else {
      pushToast({ kind: 'error', title: 'Could not open WhatsApp', body: result.error });
    }
  };

  const logReply = (entry: (typeof queue)[number], text: string) => {
    const body = text.trim();
    if (!body) {
      pushToast({ kind: 'warning', title: 'Nothing to log', body: 'Write the reply first.' });
      return;
    }
    addMessageLog({
      phone: entry.phone,
      name: entry.name,
      body,
      direction: 'outbound',
      status: 'sent',
    });
    setDrafts((prev) => {
      const next = { ...prev };
      delete next[entry.phone];
      return next;
    });
    pushToast({ kind: 'success', title: 'Reply logged', body: `${entry.name} leaves the queue.` });
  };

  return (
    <PageBody>
      <PageHeader
        eyebrow="WhatsApp"
        eyebrowIcon={<MessagesSquare className="h-3.5 w-3.5" />}
        title="Follow-ups"
        description="Customers waiting for an answer, longest wait first, with a draft reply from your templates. Replying in WhatsApp is your action; this records it."
        actions={
          <>
            <Link to="/whatsapp/messages" className="btn btn-ghost btn-sm">
              Message log
            </Link>
            <label className="flex items-center gap-2 text-xs font-medium text-ink-600">
              Reply target
              <Select
                value={String(targetHours)}
                onChange={(e) => setTargetHours(Number(e.target.value))}
                aria-label="Reply target in hours"
                className="h-8 w-auto"
              >
                {TARGET_OPTIONS.map((h) => (
                  <option key={h} value={h}>
                    {h}h
                  </option>
                ))}
              </Select>
            </label>
          </>
        }
      />

      <section className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <StatCard
          label="Waiting"
          value={summary.total}
          hint="Unanswered conversations"
          tone={summary.total ? 'warning' : 'success'}
          icon={<MessageSquareReply className="h-4 w-4" />}
        />
        <StatCard
          label="Overdue"
          value={summary.overdue}
          hint={`Past the ${targetHours}h target`}
          tone={summary.overdue ? 'danger' : 'success'}
          icon={<AlertCircle className="h-4 w-4" />}
        />
        <StatCard
          label="Longest wait"
          value={summary.total ? formatWaiting(summary.oldestHours) : '—'}
          hint="Oldest unanswered message"
        />
        <StatCard
          label="Reachable"
          value={summary.reachable}
          hint={summary.total - summary.reachable ? 'Blocked or opted out' : 'All can be replied to'}
          tone={summary.reachable === summary.total ? 'success' : 'info'}
        />
      </section>

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search name, number, message or tag…"
          leftAddon={<Search className="h-4 w-4" />}
          className="h-9 max-w-sm"
          aria-label="Search follow-ups"
        />
        <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-white/10 bg-surface px-3 py-2 text-xs font-medium text-ink-700">
          <input
            type="checkbox"
            checked={overdueOnly}
            onChange={(e) => setOverdueOnly(e.target.checked)}
            className="h-4 w-4 rounded border-white/[0.14] text-brand-600 focus:ring-brand-500/40"
          />
          Overdue only
        </label>
        <Button
          size="sm"
          variant="ghost"
          onClick={() => void loadBridgeInbound(true)}
          disabled={bridgeLoading}
          leftIcon={<RefreshCw className={`h-3.5 w-3.5 ${bridgeLoading ? 'animate-spin' : ''}`} />}
          title="Read inbound messages the local bridge saw while the app was closed"
        >
          Bridge inbox{bridgeInbound.length ? ` (${bridgeInbound.length})` : ''}
        </Button>
        <span className="ml-auto text-xs text-ink-500">
          {rows.length} of {queue.length} waiting
        </span>
      </div>

      {rows.length === 0 ? (
        <Panel>
          <div className="py-10 text-center">
            <CheckCheck className="mx-auto h-8 w-8 text-ink-600" />
            <p className="mt-2 font-display text-base font-semibold text-ink-900">
              {queue.length === 0 ? 'No customer is waiting.' : 'Nothing matches these filters.'}
            </p>
            <p className="mx-auto mt-1 max-w-md text-sm text-ink-500">
              {queue.length === 0
                ? 'Every inbound message has an outbound reply after it. New unanswered messages appear here automatically.'
                : 'Clear the search or the overdue filter to see the rest of the queue.'}
            </p>
          </div>
        </Panel>
      ) : (
        <div className="space-y-3">
          {rows.map((entry) => {
            const text = draftFor(entry.phone, entry.draft);
            return (
              <Panel key={entry.phone} bodyClassName="p-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="truncate text-sm font-semibold text-ink-900">{entry.name}</p>
                      <span className="font-mono text-xs text-ink-500">{entry.phone}</span>
                      {entry.isOverdue ? (
                        <Badge variant="danger" size="sm">
                          overdue {formatWaiting(entry.overdueHours)}
                        </Badge>
                      ) : (
                        <Badge variant="muted" size="sm">
                          waiting {formatWaiting(entry.waitingHours)}
                        </Badge>
                      )}
                      {entry.blocked ? (
                        <Badge variant="danger" size="sm">
                          blocked
                        </Badge>
                      ) : entry.optedOut ? (
                        <Badge variant="danger" size="sm">
                          opted out
                        </Badge>
                      ) : entry.optedIn ? (
                        <Badge variant="success" size="sm">
                          opted in
                        </Badge>
                      ) : null}
                      {entry.tags.map((t) => (
                        <Badge key={t} variant="muted" size="sm">
                          {t}
                        </Badge>
                      ))}
                    </div>
                    <div className="mt-1.5 flex items-start gap-1.5 text-xs text-ink-600">
                      <ArrowDownLeft className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                      <span className="min-w-0 whitespace-pre-wrap break-words">
                        {entry.preview}
                        {entry.inboundCount > 1 ? ` (+${entry.inboundCount - 1} more)` : ''}
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] text-ink-500">
                      first waiting since {new Date(entry.inboundAt).toLocaleString()}
                    </p>
                  </div>
                </div>

                {entry.canReply ? (
                  <div className="mt-3 space-y-2">
                    <Textarea
                      rows={3}
                      value={text}
                      onChange={(e) => setDraft(entry.phone, e.target.value)}
                      aria-label={`Draft reply to ${entry.name}`}
                      hint={
                        entry.unfilled.length
                          ? `Fill in before sending: ${entry.unfilled.join(', ')}`
                          : entry.templateId
                            ? 'From your template. Edit freely.'
                            : 'No matching template; this is a neutral acknowledgement.'
                      }
                    />
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        size="sm"
                        onClick={() => openInWhatsApp(entry.phone, text, entry.canReply)}
                        leftIcon={<Send className="h-3.5 w-3.5" />}
                        disabled={!text.trim()}
                      >
                        Open in WhatsApp
                      </Button>
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => logReply(entry, text)}
                        leftIcon={<CheckCheck className="h-3.5 w-3.5" />}
                        disabled={!text.trim()}
                      >
                        Log as replied
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => void copy(text)}
                        leftIcon={<Copy className="h-3.5 w-3.5" />}
                      >
                        Copy
                      </Button>
                      <span className="text-[11px] text-ink-500">
                        Logging records the reply in the message history and clears this row.
                      </span>
                    </div>
                  </div>
                ) : (
                  <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl border border-white/10 bg-surface-soft p-3">
                    <ShieldOff className="h-4 w-4 text-ink-500" />
                    <p className="min-w-0 flex-1 text-xs text-ink-600">
                      {entry.blocked
                        ? 'This contact is blocked. Unblock them in Audience before replying.'
                        : 'This contact opted out of WhatsApp messages. Their message is recorded, but nothing may be sent.'}
                    </p>
                    <Link to="/whatsapp/audience" className="btn btn-secondary btn-sm">
                      Open Audience
                    </Link>
                  </div>
                )}
              </Panel>
            );
          })}
        </div>
      )}
    </PageBody>
  );
};
