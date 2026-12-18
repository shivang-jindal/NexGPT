/**
 * Operator queue for conversations the WhatsApp engine refused to answer on
 * its own.
 *
 * The engine writes an `operator-required` entry when an applied rule asks for
 * a human. This page ingests those entries, lets the operator answer them, and
 * records what actually happened:
 *
 *   - a reply is only marked sent after the bridge confirms it,
 *   - "I replied manually" is recorded as NOT sent by the app,
 *   - notifying the owner or reordering stock is internal and says so.
 *
 * It used to mark a prompt resolved as "told buyer" without sending anything.
 */
import * as React from 'react';
import { AlertTriangle, BellRing, CheckCircle2, PackageCheck, RefreshCw } from 'lucide-react';
import { useWorkOSWholesalerStore } from '@/store/workosStore';
import { Badge, Button, Empty, Modal, Textarea } from '@/shared/components/ui';
import { PageBody, PageHeader, Panel } from '@/shared/components/layout/Page';
import { formatRelative } from '@/shared/utils/date';
import { formatDisplay } from '@/shared/utils/phone';
import { sendViaBridge } from '@/modules/whatsapp/bridge';
import { readEngine } from '../engine';
import type { OutOfStockPromptEvent } from '@/shared/types';

export const OutOfStockPromptsPage: React.FC = () => {
  const prompts = useWorkOSWholesalerStore((s) => s.outOfStockPrompts);
  const stockItems = useWorkOSWholesalerStore((s) => s.stockItems);
  const resolvePrompt = useWorkOSWholesalerStore((s) => s.resolveOutOfStockPrompt);
  const ingestPrompt = useWorkOSWholesalerStore((s) => s.ingestOperatorPrompt);
  const adjustStock = useWorkOSWholesalerStore((s) => s.adjustStock);
  const pushToast = useWorkOSWholesalerStore((s) => s.pushToast);

  const [tab, setTab] = React.useState<'pending' | 'resolved'>('pending');
  const [engineState, setEngineState] = React.useState<'unknown' | 'reachable' | 'unreachable'>('unknown');
  const [engineError, setEngineError] = React.useState('');
  const [ingested, setIngested] = React.useState(0);
  const [active, setActive] = React.useState<OutOfStockPromptEvent | null>(null);
  const [reply, setReply] = React.useState('');
  const [note, setNote] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [sendError, setSendError] = React.useState('');

  /** Pull operator-required events from the engine into the local queue. */
  const refreshFromEngine = React.useCallback(async () => {
    const result = await readEngine();
    if (!result.ok) {
      setEngineState('unreachable');
      setEngineError(result.error);
      return;
    }
    setEngineState('reachable');
    setEngineError('');
    let added = 0;
    const known = new Set(useWorkOSWholesalerStore.getState().outOfStockPrompts.map((p) => p.id));
    for (const entry of result.value.recent) {
      if (!entry.operatorRequired) continue;
      const id = entry.id ?? `engine-${entry.at}-${entry.from}`;
      if (known.has(id)) continue;
      ingestPrompt({
        id,
        at: entry.at,
        from: entry.from,
        body: entry.body,
        ruleId: entry.ruleId,
        stockItemId: entry.stockItemId,
        stockItemName: entry.stockItemName,
      });
      known.add(id);
      added += 1;
    }
    setIngested((n) => n + added);
    if (added) pushToast({ kind: 'info', title: `Imported ${added} engine prompt(s)` });
  }, [ingestPrompt, pushToast]);

  React.useEffect(() => {
    void refreshFromEngine();
  }, [refreshFromEngine]);

  const pending = prompts.filter((p) => p.pending);
  const resolved = prompts.filter((p) => !p.pending);
  const rows = tab === 'pending' ? pending : resolved;

  const openPrompt = (p: OutOfStockPromptEvent) => {
    setActive(p);
    setReply(
      `Sorry, ${p.stockItemName === 'Unspecified item' ? 'that item' : p.stockItemName} is not available right now. We will message you when it is back in stock.`,
    );
    setNote('');
    setSendError('');
  };

  const close = () => {
    setActive(null);
    setBusy(false);
    setSendError('');
  };

  const sendReply = async () => {
    if (!active) return;
    const text = reply.trim();
    if (!text) return;
    setBusy(true);
    setSendError('');
    const result = await sendViaBridge(active.phone, text);
    setBusy(false);
    if (!result.ok) {
      setSendError(result.error ?? 'The message could not be sent.');
      return;
    }
    resolvePrompt(active.id, 'reply_not_available', note.trim() || `Sent: ${text}`, true);
    pushToast({ kind: 'success', title: 'Reply sent', body: formatDisplay(active.phone) });
    close();
  };

  const markRepliedManually = () => {
    if (!active) return;
    resolvePrompt(
      active.id,
      'reply_not_available',
      note.trim() || 'Replied manually outside the app.',
      false,
    );
    pushToast({ kind: 'info', title: 'Marked as answered outside the app', body: 'No message was sent by NexGPT.' });
    close();
  };

  const notifyOwner = () => {
    if (!active) return;
    resolvePrompt(active.id, 'notify_owner_purchase', note.trim() || 'Owner notified to purchase.', false);
    pushToast({ kind: 'success', title: 'Owner notified', body: 'No customer message was sent.' });
    close();
  };

  const reorder = (qty: number) => {
    if (!active) return;
    if (!active.stockItemId) return;
    resolvePrompt(active.id, 'notify_owner_purchase', note.trim() || `Reorder ${qty} units.`, false);
    adjustStock(active.stockItemId, qty, 'Restock from operator prompt', 'purchase');
    pushToast({ kind: 'success', title: `Added ${qty} units to stock`, body: active.stockItemName });
    close();
  };

  return (
    <PageBody>
      <PageHeader
        eyebrow="Automation"
        eyebrowIcon={<AlertTriangle className="h-3.5 w-3.5" />}
        title="Operator queue"
        description="Conversations the WhatsApp engine paused for a human. A reply is only marked sent after the bridge confirms it."
        actions={
          <>
            <Button
              size="sm"
              variant="secondary"
              leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
              onClick={() => void refreshFromEngine()}
            >
              Refresh from engine
            </Button>
            <div className="flex rounded-xl border border-white/10 bg-surface p-0.5 shadow-soft">
              {(['pending', 'resolved'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setTab(t)}
                  className={
                    'rounded-lg px-3 py-1.5 text-xs font-medium transition ' +
                    (tab === t ? 'bg-brand-600 text-ink-50' : 'text-ink-600 hover:bg-night-800')
                  }
                >
                  {t === 'pending' ? `Pending (${pending.length})` : `Resolved (${resolved.length})`}
                </button>
              ))}
            </div>
          </>
        }
      />

      {engineState === 'unreachable' ? (
        <div className="mb-4 flex items-start gap-3 rounded-xl border border-amber-500/30 bg-amber-500/[0.06] p-4">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
          <div>
            <p className="text-sm font-medium text-ink-900">The local backend is not running.</p>
            <p className="mt-1 text-xs text-ink-500">
              New prompts cannot be imported and replies cannot be sent. Showing prompts already stored on this
              machine. {engineError}
            </p>
          </div>
        </div>
      ) : null}

      {rows.length === 0 ? (
        <Empty
          title={tab === 'pending' ? 'Nothing waiting' : 'Nothing resolved yet'}
          description={
            tab === 'pending'
              ? 'The WhatsApp engine creates a prompt when an applied rule asks for a human. Apply your rules on the Automation page, then a matching inbound message appears here.'
              : 'Decisions you make will be listed here, including whether a reply was actually sent.'
          }
          icon={tab === 'pending' ? <CheckCircle2 className="h-7 w-7" /> : <AlertTriangle className="h-7 w-7" />}
        />
      ) : (
        <div className="space-y-3">
          {rows.map((p) => {
            const item = stockItems.find((s) => s.id === p.stockItemId);
            const low = item ? item.qty <= item.minQty : false;
            return (
              <Panel
                key={p.id}
                title={
                  <span className="flex flex-wrap items-center gap-2">
                    {p.stockItemName}
                    {p.pending ? (
                      <Badge variant="warning" size="sm">
                        awaiting decision
                      </Badge>
                    ) : (
                      <Badge variant="success" size="sm">
                        {p.choice === 'reply_not_available'
                          ? p.replySent
                            ? 'buyer replied to'
                            : 'answered outside the app'
                          : 'owner notified'}
                      </Badge>
                    )}
                    {low ? (
                      <Badge variant="danger" size="sm">
                        {item?.qty ?? 0} in stock
                      </Badge>
                    ) : null}
                  </span>
                }
                description={`${formatDisplay(p.phone)} · ${formatRelative(p.createdAt)}`}
              >
                <p className="rounded-xl border border-white/10 bg-surface-soft p-3 text-sm italic text-ink-700">
                  “{p.incomingMessage}”
                </p>

                {p.pending ? (
                  <div className="mt-4 flex flex-wrap gap-2">
                    <Button leftIcon={<AlertTriangle className="h-4 w-4" />} onClick={() => openPrompt(p)}>
                      Answer the buyer
                    </Button>
                    <Button
                      variant="secondary"
                      leftIcon={<BellRing className="h-4 w-4" />}
                      onClick={() => {
                        setActive(p);
                        setReply('');
                        setNote('');
                        setSendError('');
                      }}
                    >
                      Notify owner to purchase
                    </Button>
                  </div>
                ) : (
                  <dl className="mt-3 grid gap-3 sm:grid-cols-3">
                    <div>
                      <dt className="text-[11px] uppercase tracking-wider text-ink-500">Decision</dt>
                      <dd className="text-sm text-ink-900">
                        {p.choice === 'reply_not_available'
                          ? p.replySent
                            ? 'Replied to the buyer'
                            : 'Answered outside the app'
                          : 'Owner notified to purchase'}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[11px] uppercase tracking-wider text-ink-500">Decided by</dt>
                      <dd className="text-sm text-ink-900">{p.decidedBy ?? 'Operator'}</dd>
                    </div>
                    <div>
                      <dt className="text-[11px] uppercase tracking-wider text-ink-500">Note</dt>
                      <dd className="text-sm text-ink-900">{p.operatorNote ?? '—'}</dd>
                    </div>
                  </dl>
                )}
              </Panel>
            );
          })}
        </div>
      )}

      {ingested > 0 ? (
        <p className="mt-4 text-xs text-ink-500">{ingested} prompt(s) imported from the engine this visit.</p>
      ) : null}

      <Modal
        open={active !== null}
        onClose={close}
        title={active?.stockItemName ?? ''}
        description="Choose what happens in this conversation."
        size="lg"
      >
        {active ? (
          <div className="space-y-4">
            <div className="rounded-xl border border-white/10 bg-surface-soft p-3 text-sm text-ink-700">
              <p className="text-xs text-ink-500">Incoming from {formatDisplay(active.phone)}</p>
              <p className="mt-1 italic">“{active.incomingMessage}”</p>
            </div>

            {reply ? (
              <Textarea
                label="Reply to the buyer"
                rows={3}
                value={reply}
                onChange={(e) => setReply(e.target.value)}
                hint="Sent through the linked WhatsApp bridge. Nothing is sent until you press Send."
              />
            ) : (
              <p className="text-sm text-ink-600">
                This records an internal decision. No message is sent to the buyer.
              </p>
            )}

            <Textarea
              label="Internal note"
              rows={2}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Supplier will restock by Friday."
              hint="Only visible to you — never sent to the buyer."
            />

            {sendError ? (
              <div className="rounded-xl border border-rose-500/30 bg-rose-500/[0.06] p-3 text-xs text-rose-300">
                <p className="font-medium">The reply was not sent.</p>
                <p className="mt-1">{sendError}</p>
                <p className="mt-1 text-ink-500">
                  You can answer from your phone and then record it, or notify the owner instead.
                </p>
              </div>
            ) : null}

            <div className="space-y-2">
              {reply ? (
                <>
                  <Button className="w-full justify-start" loading={busy} onClick={() => void sendReply()}>
                    Send reply via WhatsApp
                  </Button>
                  <Button className="w-full justify-start" variant="secondary" onClick={markRepliedManually}>
                    I replied manually (records no send)
                  </Button>
                </>
              ) : (
                <Button className="w-full justify-start" leftIcon={<BellRing className="h-4 w-4" />} onClick={notifyOwner}>
                  Notify the owner to purchase
                </Button>
              )}

              <p className="pt-1 text-[11px] font-semibold uppercase tracking-wider text-ink-600">
                Or notify and record a restock
              </p>
              <div className="flex flex-wrap gap-2">
                {[10, 25, 50].map((qty) => (
                  <Button
                    key={qty}
                    size="sm"
                    variant="outline"
                    disabled={!active.stockItemId}
                    leftIcon={<PackageCheck className="h-3.5 w-3.5" />}
                    onClick={() => reorder(qty)}
                  >
                    Reorder {qty} units
                  </Button>
                ))}
              </div>
              <p className="text-[11px] text-ink-500">
                {active.stockItemId
                  ? 'Reordering writes an append-only stock-change entry.'
                  : 'This prompt names no stock item, so there is nothing to reorder.'}
              </p>
            </div>
          </div>
        ) : null}
      </Modal>
    </PageBody>
  );
};
