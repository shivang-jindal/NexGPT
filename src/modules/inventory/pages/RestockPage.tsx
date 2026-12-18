/**
 * Restock queue.
 *
 * A low-stock alert says something is short; it does not say what was decided.
 * This page is the decision: how many to buy, from whom, and whether it
 * actually arrived. Receiving an entry adds the units to stock through the same
 * audited action the inventory page uses, so the queue can never claim stock
 * that the stock table does not have.
 */
import * as React from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowLeft,
  CheckCircle2,
  PackageCheck,
  PackagePlus,
  ShoppingCart,
  TrendingDown,
  Truck,
  XCircle,
} from 'lucide-react';
import { Badge, Button, Input, Modal, Select, StatCard, Textarea } from '@/shared/components/ui';
import { PageBody, PageHeader, Panel } from '@/shared/components/layout/Page';
import { useWorkOSWholesalerStore } from '@/store/workosStore';
import { formatRelative } from '@/shared/utils/date';
import { formatMoney } from '../inventoryQuery';
import { restockCandidates, summariseRestock } from '../restock';
import {
  forecastRestock,
  summariseForecast,
  formatDaysOfCover,
  DEFAULT_LEAD_TIME_DAYS,
  type ForecastUrgency,
} from '../forecast';
import type { RestockEntry, RestockStatus } from '@/shared/types';

const STATUS_TONE: Record<RestockStatus, 'muted' | 'info' | 'success' | 'danger'> = {
  needed: 'muted',
  ordered: 'info',
  received: 'success',
  cancelled: 'danger',
};

const URGENCY_TONE: Record<ForecastUrgency, 'danger' | 'warning' | 'info' | 'muted'> = {
  out: 'danger',
  critical: 'danger',
  soon: 'warning',
  watch: 'info',
  healthy: 'muted',
};

const URGENCY_LABEL: Record<ForecastUrgency, string> = {
  out: 'out of stock',
  critical: 'order now',
  soon: 'running out',
  watch: 'watch',
  healthy: 'healthy',
};

type Tab = 'open' | 'history' | 'all';

export const RestockPage: React.FC = () => {
  const stockItems = useWorkOSWholesalerStore((s) => s.stockItems);
  const stockChangeLogs = useWorkOSWholesalerStore((s) => s.stockChangeLogs);
  const entries = useWorkOSWholesalerStore((s) => s.restockEntries);
  const queueRestock = useWorkOSWholesalerStore((s) => s.queueRestock);
  const updateRestockEntry = useWorkOSWholesalerStore((s) => s.updateRestockEntry);
  const markRestockOrdered = useWorkOSWholesalerStore((s) => s.markRestockOrdered);
  const receiveRestock = useWorkOSWholesalerStore((s) => s.receiveRestock);
  const cancelRestock = useWorkOSWholesalerStore((s) => s.cancelRestock);
  const removeRestockEntry = useWorkOSWholesalerStore((s) => s.removeRestockEntry);
  const pushToast = useWorkOSWholesalerStore((s) => s.pushToast);

  const [tab, setTab] = React.useState<Tab>('open');
  const [leadTimeDays, setLeadTimeDays] = React.useState(DEFAULT_LEAD_TIME_DAYS);
  const [ordering, setOrdering] = React.useState<RestockEntry | null>(null);
  const [supplier, setSupplier] = React.useState('');
  const [receiving, setReceiving] = React.useState<RestockEntry | null>(null);
  const [receivedQty, setReceivedQty] = React.useState('');
  const [receiveNote, setReceiveNote] = React.useState('');

  const summary = React.useMemo(() => summariseRestock(entries, stockItems), [entries, stockItems]);
  const candidates = React.useMemo(() => restockCandidates(stockItems, entries), [stockItems, entries]);
  const forecast = React.useMemo(
    () => forecastRestock(stockItems, entries, stockChangeLogs, { leadTimeDays }),
    [stockItems, entries, stockChangeLogs, leadTimeDays],
  );
  const forecastSummary = React.useMemo(() => summariseForecast(forecast), [forecast]);

  const rows = entries.filter((e) =>
    tab === 'all' ? true : tab === 'open' ? e.status === 'needed' || e.status === 'ordered' : e.status === 'received' || e.status === 'cancelled',
  );

  const queue = (stockItemId: string, qty?: number) => {
    const result = queueRestock({ stockItemId, qty });
    if (!result) return;
    pushToast(
      result.created
        ? { kind: 'success', title: 'Added to restock queue', body: `${result.entry.stockItemName} · ${result.entry.qty} ${result.entry.unit}` }
        : { kind: 'info', title: 'Already queued', body: result.entry.stockItemName },
    );
  };

  const queueAll = () => {
    let added = 0;
    for (const item of candidates) {
      if (queueRestock({ stockItemId: item.id })?.created) added += 1;
    }
    pushToast({
      kind: added ? 'success' : 'info',
      title: added ? `Queued ${added} item(s)` : 'Nothing new to queue',
    });
  };

  const openOrder = (entry: RestockEntry) => {
    setOrdering(entry);
    setSupplier(entry.supplier ?? '');
  };

  const confirmOrder = () => {
    if (!ordering) return;
    if (markRestockOrdered(ordering.id, supplier)) {
      pushToast({ kind: 'success', title: 'Marked as ordered', body: ordering.stockItemName });
    } else {
      pushToast({ kind: 'error', title: 'Could not update', body: 'The entry is no longer waiting to be ordered.' });
    }
    setOrdering(null);
  };

  const openReceive = (entry: RestockEntry) => {
    setReceiving(entry);
    setReceivedQty(String(entry.qty));
    setReceiveNote('');
  };

  const confirmReceive = () => {
    if (!receiving) return;
    const result = receiveRestock(receiving.id, Number(receivedQty), receiveNote);
    if (result.ok) {
      pushToast({
        kind: 'success',
        title: 'Stock received',
        body: `${result.entry?.receivedQty ?? 0} ${receiving.unit} added to ${receiving.stockItemName}`,
      });
    } else {
      pushToast({ kind: 'error', title: 'Not received', body: result.error ?? 'Unknown error.' });
    }
    setReceiving(null);
  };

  const cancel = (entry: RestockEntry) => {
    if (!cancelRestock(entry.id, 'Cancelled from the restock queue')) return;
    pushToast({ kind: 'info', title: 'Entry cancelled', body: entry.stockItemName });
  };

  return (
    <PageBody>
      <PageHeader
        eyebrow="Inventory"
        eyebrowIcon={<ShoppingCart className="h-3.5 w-3.5" />}
        title="Restock queue"
        description="What to buy next, what is on order, and what actually arrived. Receiving stock writes to the same audit log as a manual adjustment."
        actions={
          <>
            <Link to="/inventory" className="btn btn-ghost btn-sm">
              <ArrowLeft className="mr-1 h-4 w-4" /> Back to stock
            </Link>
            <Button
              size="sm"
              leftIcon={<PackagePlus className="h-4 w-4" />}
              onClick={queueAll}
              disabled={candidates.length === 0}
            >
              Queue all low stock
            </Button>
          </>
        }
      />

      <section className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <StatCard label="To order" value={summary.needed} hint="Open lines still needed" tone={summary.needed ? 'warning' : 'success'} icon={<ShoppingCart className="h-4 w-4" />} />
        <StatCard label="On order" value={summary.ordered} hint="Waiting for delivery" tone="info" icon={<Truck className="h-4 w-4" />} />
        <StatCard label="Units to buy" value={summary.unitsNeeded + summary.unitsOrdered} hint={`${summary.unitsNeeded} needed · ${summary.unitsOrdered} ordered`} />
        <StatCard
          label="Estimated cost"
          value={formatMoney(summary.estimatedCost)}
          hint={summary.unpriced ? `${summary.unpriced} line(s) have no cost price` : 'Open lines at recorded cost'}
        />
      </section>

      <Panel
        className="mb-4"
        title="Stockout forecast"
        description="Projected from recorded stock movements. It is an estimate, not a promise: confidence says how much history it has."
        actions={
          <label className="flex items-center gap-2 text-xs font-medium text-ink-600">
            Lead time
            <Input
              type="number"
              min={1}
              max={120}
              value={String(leadTimeDays)}
              aria-label="Supplier lead time in days"
              onChange={(e) => setLeadTimeDays(Math.max(1, Math.min(120, Number(e.target.value) || 1)))}
              className="h-8 w-16"
            />
            days
          </label>
        }
      >
        {forecast.length === 0 ? (
          <div className="py-4 text-center">
            <TrendingDown className="mx-auto h-7 w-7 text-ink-600" />
            <p className="mt-2 text-sm font-medium text-ink-900">No movement to project from yet.</p>
            <p className="mx-auto mt-1 max-w-md text-sm text-ink-500">
              The forecast reads the stock change log. Adjust quantities, receive purchases or
              record sales and it starts ranking items by how soon they run out.
            </p>
          </div>
        ) : (
          <>
            <p className="mb-2 text-xs text-ink-500">
              {forecastSummary.out + forecastSummary.critical} item(s) need a decision inside the{' '}
              {leadTimeDays}-day lead time
              {forecastSummary.nextStockoutAt
                ? ` · next run-out ${new Date(forecastSummary.nextStockoutAt).toLocaleDateString()}`
                : ''}
              .
            </p>
            <ul className="divide-y divide-white/[0.08]">
              {forecast.map((row) => (
                <li key={row.stockItemId} className="flex flex-wrap items-center justify-between gap-2 py-2.5 first:pt-0 last:pb-0">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="truncate text-sm font-medium text-ink-900">{row.name}</p>
                      <Badge variant={URGENCY_TONE[row.urgency]} size="sm">
                        {URGENCY_LABEL[row.urgency]}
                      </Badge>
                      <Badge variant="muted" size="sm">
                        {row.confidence} confidence
                      </Badge>
                    </div>
                    <p className="text-xs text-ink-500">
                      {row.qty} {row.unit} on hand · {row.perDay.toFixed(2)}/day from{' '}
                      {row.movements} movement{row.movements === 1 ? '' : 's'}
                      {row.daysOfCover !== null
                        ? ` · ${formatDaysOfCover(row.daysOfCover)} left`
                        : ''}
                      {row.stockoutAt ? ` (${new Date(row.stockoutAt).toLocaleDateString()})` : ''}
                    </p>
                  </div>
                  {row.queued ? (
                    <Badge variant="info" size="sm">
                      already queued
                    </Badge>
                  ) : (
                    <Button size="sm" variant="secondary" onClick={() => queue(row.stockItemId, row.suggestedQty)}>
                      Queue {row.suggestedQty}
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          </>
        )}
      </Panel>

      {candidates.length > 0 ? (
        <Panel
          className="mb-4"
          title="Low stock, not queued"
          description="At or below the minimum and not already on the list."
        >
          <ul className="divide-y divide-white/[0.08]">
            {candidates.map((item) => (
              <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 first:pt-0 last:pb-0">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-ink-900">{item.name}</p>
                  <p className="text-xs text-ink-500">
                    {item.qty} in stock · minimum {item.minQty} {item.unit}
                    {item.maxQty !== undefined ? ` · max ${item.maxQty}` : ''}
                  </p>
                </div>
                <Button size="sm" variant="secondary" onClick={() => queue(item.id)}>
                  Queue
                </Button>
              </li>
            ))}
          </ul>
        </Panel>
      ) : null}

      <Panel
        title="Queue"
        description="Open work first; received and cancelled entries stay as history."
        actions={
          <div className="flex rounded-xl border border-white/10 bg-surface p-0.5">
            {(['open', 'history', 'all'] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setTab(t)}
                className={
                  'rounded-lg px-3 py-1.5 text-xs font-medium capitalize transition ' +
                  (tab === t ? 'bg-brand-600 text-ink-50' : 'text-ink-600 hover:bg-night-800')
                }
              >
                {t}
              </button>
            ))}
          </div>
        }
        bodyClassName="p-0"
      >
        {rows.length === 0 ? (
          <div className="p-10 text-center">
            <PackageCheck className="mx-auto h-7 w-7 text-ink-600" />
            <p className="mt-2 font-medium text-ink-900">
              {tab === 'history' ? 'Nothing received or cancelled yet.' : 'Nothing queued.'}
            </p>
            <p className="mt-1 text-sm text-ink-500">
              {tab === 'history'
                ? 'Completed entries are kept here so a delivery can be traced later.'
                : 'Queue an item above, or from the stock table, and it appears here.'}
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-white/[0.08]">
            {rows.map((entry) => {
              const item = stockItems.find((i) => i.id === entry.stockItemId);
              return (
                <li key={entry.id} className="flex flex-wrap items-start justify-between gap-3 p-4">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="truncate text-sm font-semibold text-ink-900">{entry.stockItemName}</p>
                      <Badge variant={STATUS_TONE[entry.status]} size="sm">
                        {entry.status}
                      </Badge>
                      {item && item.qty <= item.minQty && item.active ? (
                        <Badge variant="danger" size="sm">
                          {item.qty} in stock
                        </Badge>
                      ) : null}
                    </div>
                    <p className="mt-0.5 text-xs text-ink-500">
                      {entry.qty} {entry.unit}
                      {entry.supplier ? ` · ${entry.supplier}` : ''}
                      {' · '}
                      updated {formatRelative(entry.updatedAt)}
                      {entry.receivedQty !== undefined ? ` · received ${entry.receivedQty}` : ''}
                    </p>
                    {entry.note ? <p className="mt-1 text-xs text-ink-600">{entry.note}</p> : null}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {entry.status === 'needed' ? (
                      <>
                        <Input
                          type="number"
                          min={1}
                          value={String(entry.qty)}
                          aria-label={`Quantity to order for ${entry.stockItemName}`}
                          onChange={(e) => updateRestockEntry(entry.id, { qty: Number(e.target.value) || 1 })}
                          className="h-8 w-20"
                        />
                        <Button size="sm" onClick={() => openOrder(entry)} leftIcon={<Truck className="h-3.5 w-3.5" />}>
                          Mark ordered
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => cancel(entry)} leftIcon={<XCircle className="h-3.5 w-3.5" />}>
                          Cancel
                        </Button>
                      </>
                    ) : null}
                    {entry.status === 'ordered' ? (
                      <>
                        <Button size="sm" onClick={() => openReceive(entry)} leftIcon={<CheckCircle2 className="h-3.5 w-3.5" />}>
                          Receive
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => cancel(entry)} leftIcon={<XCircle className="h-3.5 w-3.5" />}>
                          Cancel
                        </Button>
                      </>
                    ) : null}
                    {entry.status === 'received' || entry.status === 'cancelled' ? (
                      <Button size="sm" variant="ghost" onClick={() => removeRestockEntry(entry.id)}>
                        Remove
                      </Button>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Panel>

      <Modal
        open={ordering !== null}
        onClose={() => setOrdering(null)}
        title={`Order ${ordering?.stockItemName ?? ''}`}
        description="Records the decision. Nothing is sent to the supplier from here."
        footer={
          <>
            <Button variant="ghost" onClick={() => setOrdering(null)}>
              Cancel
            </Button>
            <Button onClick={confirmOrder}>Mark as ordered</Button>
          </>
        }
      >
        <div className="space-y-4">
          <Input
            label="Supplier (optional)"
            value={supplier}
            onChange={(e) => setSupplier(e.target.value)}
            placeholder="Surat Cotton Mills"
          />
          <p className="text-xs text-ink-500">
            {ordering ? `${ordering.qty} ${ordering.unit} planned.` : ''} You can still change the quantity
            before receiving.
          </p>
        </div>
      </Modal>

      <Modal
        open={receiving !== null}
        onClose={() => setReceiving(null)}
        title={`Receive ${receiving?.stockItemName ?? ''}`}
        description="Adds the received units to stock and closes this queue entry."
        footer={
          <>
            <Button variant="ghost" onClick={() => setReceiving(null)}>
              Cancel
            </Button>
            <Button onClick={confirmReceive}>Receive into stock</Button>
          </>
        }
      >
        <div className="space-y-4">
          <Input
            label={`Quantity received (${receiving?.unit ?? 'units'})`}
            type="number"
            min={0}
            value={receivedQty}
            onChange={(e) => setReceivedQty(e.target.value)}
            hint="Leave lower than planned if the supplier sent less. The difference stays in the audit log."
          />
          <Textarea
            label="Note (optional)"
            rows={2}
            value={receiveNote}
            onChange={(e) => setReceiveNote(e.target.value)}
            placeholder="Short shipment, 5 sets pending."
          />
          {receiving ? (
            <div>
              <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-ink-500">
                Destination item
              </label>
              <Select value={receiving.stockItemId} disabled>
                <option value={receiving.stockItemId}>{receiving.stockItemName}</option>
              </Select>
            </div>
          ) : null}
        </div>
      </Modal>
    </PageBody>
  );
};
