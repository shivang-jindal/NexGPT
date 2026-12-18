/**
 * Stock on hand.
 *
 * This page is the write path for the inventory model: create, edit, delete,
 * adjust, export and queue for restock. Before this, the table could only nudge
 * a quantity by one and there was no way to add an item at all, even though the
 * store and the audit log already supported the full record.
 */
import * as React from 'react';
import { Link } from 'react-router-dom';
import { Boxes, Download, PackagePlus, Pencil, Plus, Search, ShoppingCart } from 'lucide-react';
import { Badge, Button, Input, Select, StatCard } from '@/shared/components/ui';
import { PageBody, PageHeader, Panel } from '@/shared/components/layout/Page';
import { useWorkOSWholesalerStore } from '@/store/workosStore';
import { cn } from '@/shared/utils/cn';
import { StockItemForm } from '../StockItemForm';
import {
  EMPTY_FILTERS,
  filterStockItems,
  formatMoney,
  isLowStock,
  stockCategories,
  stockCsv,
  stockValuation,
  type InventoryFilters,
} from '../inventoryQuery';
import type { StockItem } from '@/shared/types';

function downloadText(filename: string, text: string, mime = 'text/csv;charset=utf-8') {
  const blob = new Blob([`\uFEFF${text}`], { type: mime });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export const InventoryPage: React.FC = () => {
  const stockItems = useWorkOSWholesalerStore((s) => s.stockItems);
  const adjustStock = useWorkOSWholesalerStore((s) => s.adjustStock);
  const queueRestock = useWorkOSWholesalerStore((s) => s.queueRestock);
  const restockEntries = useWorkOSWholesalerStore((s) => s.restockEntries);
  const pushToast = useWorkOSWholesalerStore((s) => s.pushToast);

  const [filters, setFilters] = React.useState<InventoryFilters>(EMPTY_FILTERS);
  const [formOpen, setFormOpen] = React.useState(false);
  const [editing, setEditing] = React.useState<StockItem | null>(null);

  const rows = React.useMemo(() => filterStockItems(stockItems, filters), [stockItems, filters]);
  const categories = React.useMemo(() => stockCategories(stockItems), [stockItems]);
  const valuation = React.useMemo(() => stockValuation(stockItems), [stockItems]);
  const lowCount = stockItems.filter(isLowStock).length;
  const openRestock = restockEntries.filter((e) => e.status === 'needed' || e.status === 'ordered').length;

  const openNew = () => {
    setEditing(null);
    setFormOpen(true);
  };
  const openEdit = (item: StockItem) => {
    setEditing(item);
    setFormOpen(true);
  };

  const queue = (item: StockItem) => {
    const result = queueRestock({ stockItemId: item.id });
    if (!result) {
      pushToast({ kind: 'error', title: 'Could not queue', body: 'The stock item no longer exists.' });
      return;
    }
    pushToast(
      result.created
        ? { kind: 'success', title: 'Added to restock queue', body: `${item.name} · ${result.entry.qty} ${item.unit}` }
        : { kind: 'info', title: 'Already on the restock queue', body: `${item.name} · ${result.entry.status}` },
    );
  };

  return (
    <PageBody>
      <PageHeader
        eyebrow="Inventory"
        eyebrowIcon={<Boxes className="h-3.5 w-3.5" />}
        title="Stock"
        description="Items on hand with an append-only audit trail. Every quantity change is logged with who changed it and why."
        actions={
          <>
            <Link to="/inventory/restock" className="btn btn-secondary btn-sm">
              Restock queue{openRestock ? ` (${openRestock})` : ''}
            </Link>
            <Button
              size="sm"
              variant="secondary"
              leftIcon={<Download className="h-4 w-4" />}
              onClick={() => downloadText(`stock-${new Date().toISOString().slice(0, 10)}.csv`, stockCsv(rows))}
              disabled={rows.length === 0}
            >
              Export CSV
            </Button>
            <Button size="sm" leftIcon={<Plus className="h-4 w-4" />} onClick={openNew}>
              Add item
            </Button>
          </>
        }
      />

      <section className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <StatCard label="Items" value={stockItems.length} hint={`${stockItems.filter((i) => i.active).length} active`} icon={<Boxes className="h-4 w-4" />} />
        <StatCard label="Units on hand" value={valuation.units} tone="info" />
        <StatCard
          label="Value at cost"
          value={formatMoney(valuation.costValue)}
          hint={valuation.unpriced ? `${valuation.unpriced} item(s) have no cost price` : 'All active items priced'}
          tone="success"
        />
        <StatCard
          label="Low stock"
          value={lowCount}
          hint={lowCount ? 'At or below the minimum' : 'Nothing below its minimum'}
          tone={lowCount ? 'warning' : 'success'}
        />
      </section>

      <Panel
        title="Stock items"
        description={`${rows.length} of ${stockItems.length} shown · retail value ${formatMoney(valuation.retailValue)} · potential margin ${formatMoney(valuation.potentialMargin)}`}
        bodyClassName="p-0"
      >
        <div className="flex flex-wrap items-end gap-2 border-b border-white/10 p-4">
          <Input
            value={filters.search}
            onChange={(e) => setFilters((f) => ({ ...f, search: e.target.value }))}
            placeholder="Search name, code, category, tag…"
            leftAddon={<Search className="h-4 w-4" />}
            className="max-w-md flex-1"
            aria-label="Search stock"
          />
          <Select
            value={filters.category}
            onChange={(e) => setFilters((f) => ({ ...f, category: e.target.value }))}
            aria-label="Filter by category"
            className="w-48"
          >
            <option value="">All categories</option>
            {categories.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </Select>
          <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-white/10 bg-surface px-3 py-2 text-xs font-medium text-ink-700">
            <input
              type="checkbox"
              checked={filters.lowOnly}
              onChange={(e) => setFilters((f) => ({ ...f, lowOnly: e.target.checked }))}
              className="h-4 w-4 rounded border-white/[0.14] text-brand-600 focus:ring-brand-500/40"
            />
            Low stock only
          </label>
          <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-white/10 bg-surface px-3 py-2 text-xs font-medium text-ink-700">
            <input
              type="checkbox"
              checked={filters.activeOnly}
              onChange={(e) => setFilters((f) => ({ ...f, activeOnly: e.target.checked }))}
              className="h-4 w-4 rounded border-white/[0.14] text-brand-600 focus:ring-brand-500/40"
            />
            Active only
          </label>
        </div>

        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-white/[0.08] text-sm">
            <thead className="bg-surface-soft">
              <tr>
                <th className="px-4 py-3 text-left font-medium text-ink-500">Name</th>
                <th className="px-4 py-3 text-left font-medium text-ink-500">Code</th>
                <th className="px-4 py-3 text-left font-medium text-ink-500">Category</th>
                <th className="px-4 py-3 text-left font-medium text-ink-500">Unit</th>
                <th className="px-4 py-3 text-right font-medium text-ink-500">Qty</th>
                <th className="px-4 py-3 text-right font-medium text-ink-500">Min</th>
                <th className="px-4 py-3 text-right font-medium text-ink-500">Cost</th>
                <th className="px-4 py-3 text-center font-medium text-ink-500">Status</th>
                <th className="px-4 py-3 text-right font-medium text-ink-500">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.08]">
              {rows.map((item) => {
                const low = isLowStock(item);
                return (
                  <tr key={item.id} className="hover:bg-surface-soft/60">
                    <td className="px-4 py-3 font-medium text-ink-900">
                      <span className="block max-w-[16rem] truncate" title={item.name}>
                        {item.name}
                      </span>
                      {item.location ? <span className="block text-[11px] text-ink-500">{item.location}</span> : null}
                    </td>
                    <td className="px-4 py-3 text-ink-600">{item.code || '—'}</td>
                    <td className="px-4 py-3 text-ink-600">{item.category}</td>
                    <td className="px-4 py-3 text-ink-600">{item.unit}</td>
                    <td className={cn('px-4 py-3 text-right font-semibold', low ? 'text-rose-300' : 'text-ink-900')}>
                      {item.qty}
                    </td>
                    <td className="px-4 py-3 text-right text-ink-600">{item.minQty}</td>
                    <td className="px-4 py-3 text-right text-ink-600">
                      {item.costPrice === undefined ? '—' : formatMoney(item.costPrice)}
                    </td>
                    <td className="px-4 py-3 text-center">
                      {!item.active ? (
                        <Badge variant="muted" size="sm">
                          inactive
                        </Badge>
                      ) : low ? (
                        <Badge variant="danger" size="sm">
                          low
                        </Badge>
                      ) : (
                        <Badge variant="success" size="sm">
                          ok
                        </Badge>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap items-center justify-end gap-1.5">
                        <Button
                          size="sm"
                          variant="ghost"
                          className="h-7 px-2 text-xs"
                          aria-label={`Decrease ${item.name} by one`}
                          onClick={() => adjustStock(item.id, -1, 'Manual adjustment', 'manual')}
                        >
                          −1
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          className="h-7 px-2 text-xs"
                          aria-label={`Increase ${item.name} by one`}
                          onClick={() => adjustStock(item.id, +1, 'Manual adjustment', 'manual')}
                        >
                          +1
                        </Button>
                        <Button
                          size="sm"
                          variant="secondary"
                          className="h-7 px-2 text-xs"
                          leftIcon={<ShoppingCart className="h-3.5 w-3.5" />}
                          onClick={() => queue(item)}
                        >
                          Restock
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          className="h-7 px-2 text-xs"
                          leftIcon={<Pencil className="h-3.5 w-3.5" />}
                          aria-label={`Edit ${item.name}`}
                          onClick={() => openEdit(item)}
                        >
                          Edit
                        </Button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {rows.length === 0 ? (
            <div className="flex flex-col items-center gap-2 p-10 text-center">
              <PackagePlus className="h-7 w-7 text-ink-600" />
              <p className="font-medium text-ink-900">
                {stockItems.length === 0 ? 'No stock items yet.' : 'No items match these filters.'}
              </p>
              <p className="max-w-sm text-sm text-ink-500">
                {stockItems.length === 0
                  ? 'Add your first item to start tracking quantities, prices and changes.'
                  : 'Clear the search or the low-stock filter to see the rest of the catalogue.'}
              </p>
              {stockItems.length === 0 ? <Button size="sm" onClick={openNew}>Add item</Button> : null}
            </div>
          ) : null}
        </div>
      </Panel>

      <StockItemForm open={formOpen} item={editing} onClose={() => setFormOpen(false)} />
    </PageBody>
  );
};
