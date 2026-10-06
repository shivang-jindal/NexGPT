import * as React from 'react';
import { AlertTriangle, PackageCheck, BellRing, CheckCircle2 } from 'lucide-react';
import { useWorkOSWholesalerStore } from '@/store/workosStore';
import { Badge, Button, Empty, Modal, Textarea } from '@/shared/components/ui';
import { PageBody, PageHeader, Panel } from '@/shared/components/layout/Page';
import { formatRelative } from '@/shared/utils/date';
import { formatDisplay } from '@/shared/utils/phone';
import type { OutOfStockPromptEvent } from '@/shared/types';

/**
 * Operator decision queue.
 *
 * When a rule hits an out-of-stock condition the flow pauses here so a human
 * picks one of two outcomes: tell the buyer it is unavailable, or notify the
 * owner to purchase.
 */
export const OutOfStockPromptsPage: React.FC = () => {
  const { outOfStockPrompts, stockItems, resolveOutOfStockPrompt, adjustStock } =
    useWorkOSWholesalerStore();

  const [tab, setTab] = React.useState<'pending' | 'resolved'>('pending');
  const [active, setActive] = React.useState<OutOfStockPromptEvent | null>(null);
  const [note, setNote] = React.useState('');

  const pending = outOfStockPrompts.filter((p) => p.pending);
  const resolved = outOfStockPrompts.filter((p) => !p.pending);
  const rows = tab === 'pending' ? pending : resolved;

  const decide = (choice: NonNullable<OutOfStockPromptEvent['choice']>) => {
    if (!active) return;
    resolveOutOfStockPrompt(active.id, choice, note.trim() || undefined);
    setActive(null);
    setNote('');
  };

  const decideAndReorder = (choice: NonNullable<OutOfStockPromptEvent['choice']>, qty: number) => {
    if (!active) return;
    resolveOutOfStockPrompt(active.id, choice, note.trim() || `Reorder ${qty} units.`);
    // Restock so the item is no longer flagged as out of stock.
    adjustStock(active.stockItemId, qty, 'Restock from OOS prompt', 'manual');
    setActive(null);
    setNote('');
  };

  return (
    <PageBody>
      <PageHeader
        eyebrow="Automation"
        eyebrowIcon={<AlertTriangle className="h-3.5 w-3.5" />}
        title="Out-of-stock prompts"
        description="Paused conversations waiting on a human decision. Nothing is sent until you choose."
        actions={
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
        }
      />

      {rows.length === 0 ? (
        <Empty
          title={tab === 'pending' ? 'Nothing waiting' : 'Nothing resolved yet'}
          description={
            tab === 'pending'
              ? 'Prompts appear here when a rule matches an out-of-stock question.'
              : 'Decisions you make will be listed here.'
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
                        {p.choice === 'reply_not_available' ? 'told buyer' : 'owner notified'}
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
                    <Button leftIcon={<AlertTriangle className="h-4 w-4" />} onClick={() => setActive(p)}>
                      Reply: not available
                    </Button>
                    <Button
                      variant="secondary"
                      leftIcon={<BellRing className="h-4 w-4" />}
                      onClick={() => setActive(p)}
                    >
                      Notify owner to purchase
                    </Button>
                  </div>
                ) : (
                  <dl className="mt-3 grid gap-3 sm:grid-cols-3">
                    <div>
                      <dt className="text-[11px] uppercase tracking-wider text-ink-500">Decision</dt>
                      <dd className="text-sm text-ink-900">
                        {p.choice === 'reply_not_available' ? 'Told the buyer' : 'Owner notified'}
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

      <Modal
        open={active !== null}
        onClose={() => setActive(null)}
        title={active?.stockItemName ?? ''}
        description="Choose what happens in this conversation."
      >
        {active ? (
          <div className="space-y-4">
            <div className="rounded-xl border border-white/10 bg-surface-soft p-3 text-sm text-ink-700">
              <p className="text-xs text-ink-500">Incoming from {formatDisplay(active.phone)}</p>
              <p className="mt-1 italic">“{active.incomingMessage}”</p>
            </div>

            <Textarea
              label="Internal note"
              rows={2}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Supplier will restock by Friday."
              hint="Only visible to you — never sent to the buyer."
            />

            <div className="space-y-2">
              <Button
                className="w-full justify-start"
                leftIcon={<AlertTriangle className="h-4 w-4" />}
                onClick={() => decide('reply_not_available')}
              >
                Reply that it is not available
              </Button>
              <Button
                className="w-full justify-start"
                variant="secondary"
                leftIcon={<BellRing className="h-4 w-4" />}
                onClick={() => decide('notify_owner_purchase')}
              >
                Notify the owner to purchase
              </Button>
              <p className="pt-1 text-[11px] font-semibold uppercase tracking-wider text-ink-600">
                Or notify and record a restock
              </p>
              <div className="flex flex-wrap gap-2">
                {[10, 25, 50].map((qty) => (
                  <Button
                    key={qty}
                    size="sm"
                    variant="outline"
                    leftIcon={<PackageCheck className="h-3.5 w-3.5" />}
                    onClick={() => decideAndReorder('notify_owner_purchase', qty)}
                  >
                    Reorder {qty} units
                  </Button>
                ))}
              </div>
              <p className="text-[11px] text-ink-500">
                Reordering writes an append-only stock-change entry and clears the low-stock flag.
              </p>
            </div>
          </div>
        ) : null}
      </Modal>
    </PageBody>
  );
};
