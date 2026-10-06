import * as React from 'react';
import { Boxes, Plus, Trash2, Layers, Check, AlertTriangle } from 'lucide-react';
import { useWorkOSWholesalerStore } from '@/store/workosStore';
import { INVENTORY_UNITS } from '@/shared/constants';
import { Badge, Button, Input, Select, Empty, Panel } from '@/shared/components/ui';
import { PageBody, PageHeader } from '@/shared/components/layout/Page';
import { cn } from '@/shared/utils/cn';
import type { StockItem, StockSetComponent } from '@/shared/types';

const uid = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `cmp-${Math.random().toString(36).slice(2, 10)}`;

/**
 * Bill-of-materials builder for composite textile sets.
 *
 * Editing a set's components writes through `updateStockItem`, so every change
 * is captured in the append-only stock audit log.
 */
export const SetBuilderPage: React.FC = () => {
  const { stockItems, updateStockItem } = useWorkOSWholesalerStore();

  const sets = stockItems.filter((s) => s.type === 'set');
  const singles = stockItems.filter((s) => s.type === 'single');

  const [selectedId, setSelectedId] = React.useState<string>(sets[0]?.id ?? '');
  const selected = sets.find((s) => s.id === selectedId) ?? sets[0];

  const components: StockSetComponent[] = selected?.components ?? [];

  const commit = (next: StockSetComponent[], reason: string) => {
    if (!selected) return;
    updateStockItem(selected.id, { components: next }, reason, 'manual');
  };

  const addComponent = () => {
    commit(
      [...components, { id: uid(), name: 'New component', qtyPerSet: 1, unit: 'pcs' }],
      'Added a BOM component',
    );
  };

  const patch = (id: string, p: Partial<StockSetComponent>, reason: string) => {
    commit(
      components.map((c) => (c.id === id ? { ...c, ...p } : c)),
      reason,
    );
  };

  const remove = (id: string) => {
    commit(
      components.filter((c) => c.id !== id),
      'Removed a BOM component',
    );
  };

  /** Estimated material cost per set, from any linked single stock items. */
  const materialCost = components.reduce((sum, c) => {
    const linked = c.linkedStockItemId
      ? singles.find((s) => s.id === c.linkedStockItemId)
      : undefined;
    return sum + (linked?.costPrice ?? 0) * c.qtyPerSet;
  }, 0);

  const marginPct = selected?.sellingPrice
    ? Math.round(((selected.sellingPrice - materialCost) / selected.sellingPrice) * 100)
    : 0;

  return (
    <PageBody>
      <PageHeader
        eyebrow="Inventory"
        eyebrowIcon={<Boxes className="h-3.5 w-3.5" />}
        title="Set Builder"
        description="Define composite textile sets and their bill of materials. Every edit is written to the append-only change log."
        actions={
          <Button leftIcon={<Plus className="h-4 w-4" />} onClick={addComponent} disabled={!selected}>
            Add component
          </Button>
        }
      />

      {sets.length === 0 ? (
        <Empty
          title="No sets defined"
          description="Mark a stock item as type “set” in the inventory list to start building its BOM."
          icon={<Boxes className="h-7 w-7" />}
        />
      ) : (
        <div className="grid gap-4 lg:grid-cols-[260px_1fr]">
          <Panel title="Composite sets" bodyClassName="p-2">
            <ul className="space-y-0.5">
              {sets.map((s) => (
                <li key={s.id}>
                  <button
                    type="button"
                    onClick={() => setSelectedId(s.id)}
                    className={cn(
                      'w-full rounded-lg px-3 py-2 text-left transition',
                      s.id === selected?.id
                        ? 'bg-brand-50 text-brand-700'
                        : 'text-ink-700 hover:bg-night-800',
                    )}
                  >
                    <span className="block truncate text-sm font-medium">{s.name}</span>
                    <span className="block text-[11px] text-ink-500">
                      {s.components?.length ?? 0} components · {s.qty} {s.unit}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </Panel>

          {selected ? (
            <div className="space-y-4">
              <Panel
                title={selected.name}
                description={`${selected.code ?? 'no code'} · ${selected.qty} ${selected.unit} in stock`}
                actions={
                  <>
                    <Badge variant="info" size="sm">
                      Material cost ₹{materialCost.toFixed(0)}
                    </Badge>
                    <Badge
                      variant={marginPct > 0 ? 'success' : 'danger'}
                      size="sm"
                    >
                      {marginPct}% margin
                    </Badge>
                  </>
                }
                bodyClassName="p-0"
              >
                {components.length === 0 ? (
                  <div className="p-5">
                    <Empty
                      title="No components yet"
                      description="Add the fabrics and pieces that make up one unit of this set."
                      icon={<Layers className="h-7 w-7" />}
                      action={<Button onClick={addComponent}>Add component</Button>}
                    />
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="min-w-full divide-y divide-white/[0.08] text-sm">
                      <thead className="bg-surface-soft">
                        <tr>
                          <th className="px-4 py-2.5 text-left font-medium text-ink-500">Component</th>
                          <th className="px-4 py-2.5 text-right font-medium text-ink-500">Qty / set</th>
                          <th className="px-4 py-2.5 text-left font-medium text-ink-500">Unit</th>
                          <th className="px-4 py-2.5 text-left font-medium text-ink-500">
                            Link to stock item
                          </th>
                          <th className="px-4 py-2.5 text-right font-medium text-ink-500">
                            In stock
                          </th>
                          <th className="px-4 py-2.5" />
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-white/[0.08]">
                        {components.map((c) => {
                          const linked = c.linkedStockItemId
                            ? singles.find((s) => s.id === c.linkedStockItemId)
                            : undefined;
                          // How many whole sets the linked stock can currently support.
                          const supports = linked
                            ? Math.floor(linked.qty / Math.max(1, c.qtyPerSet))
                            : null;
                          const short = supports !== null && supports < selected.qty;

                          return (
                            <tr key={c.id} className="hover:bg-surface-soft/60">
                              <td className="px-4 py-2">
                                <Input
                                  value={c.name}
                                  onChange={(e) =>
                                    patch(c.id, { name: e.target.value }, 'Renamed a BOM component')
                                  }
                                  className="h-8 text-[13px]"
                                />
                              </td>
                              <td className="px-4 py-2">
                                <Input
                                  type="number"
                                  min={0}
                                  step={0.5}
                                  value={c.qtyPerSet}
                                  onChange={(e) =>
                                    patch(
                                      c.id,
                                      { qtyPerSet: Number(e.target.value) || 0 },
                                      'Changed a BOM quantity',
                                    )
                                  }
                                  className="h-8 text-right text-[13px]"
                                />
                              </td>
                              <td className="px-4 py-2">
                                <Select
                                  value={c.unit}
                                  onChange={(e) =>
                                    patch(
                                      c.id,
                                      { unit: e.target.value as StockSetComponent['unit'] },
                                      'Changed a BOM unit',
                                    )
                                  }
                                  className="h-8 text-[13px]"
                                >
                                  {INVENTORY_UNITS.map((u) => (
                                    <option key={u} value={u}>
                                      {u}
                                    </option>
                                  ))}
                                </Select>
                              </td>
                              <td className="px-4 py-2">
                                <Select
                                  value={c.linkedStockItemId ?? ''}
                                  onChange={(e) =>
                                    patch(
                                      c.id,
                                      {
                                        linkedStockItemId: e.target.value || undefined,
                                      },
                                      'Linked a BOM component to stock',
                                    )
                                  }
                                  className="h-8 text-[13px]"
                                >
                                  <option value="">Not tracked</option>
                                  {singles.map((s) => (
                                    <option key={s.id} value={s.id}>
                                      {s.name}
                                    </option>
                                  ))}
                                </Select>
                              </td>
                              <td className="px-4 py-2 text-right">
                                {linked ? (
                                  <span
                                    className={cn(
                                      'inline-flex items-center gap-1 text-xs font-medium',
                                      short ? 'text-rose-300' : 'text-ink-500',
                                    )}
                                  >
                                    {short ? (
                                      <AlertTriangle className="h-3.5 w-3.5" />
                                    ) : (
                                      <Check className="h-3.5 w-3.5" />
                                    )}
                                    {supports} sets
                                  </span>
                                ) : (
                                  <span className="text-xs text-ink-600">—</span>
                                )}
                              </td>
                              <td className="px-4 py-2 text-right">
                                <button
                                  type="button"
                                  className="btn-icon btn-icon-sm text-ink-600 hover:bg-rose-500/[0.12] hover:text-rose-300"
                                  onClick={() => remove(c.id)}
                                  aria-label={`Remove ${c.name}`}
                                >
                                  <Trash2 className="h-4 w-4" />
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </Panel>

              {components.some((c) => c.linkedStockItemId) ? (
                <Panel title="Coverage check" description="Whether current stock can build the sets you hold.">
                  <CoverageTable set={selected} singles={singles} components={components} />
                </Panel>
              ) : null}
            </div>
          ) : null}
        </div>
      )}
    </PageBody>
  );
};

const CoverageTable: React.FC<{
  set: StockItem;
  singles: StockItem[];
  components: StockSetComponent[];
}> = ({ set, singles, components }) => {
  const rows = components
    .map((c) => {
      const linked = c.linkedStockItemId
        ? singles.find((s) => s.id === c.linkedStockItemId)
        : undefined;
      if (!linked) return null;
      const needed = c.qtyPerSet * set.qty;
      return {
        name: c.name,
        stockItem: linked.name,
        needed,
        available: linked.qty,
        shortfall: Math.max(0, needed - linked.qty),
      };
    })
    .filter((r): r is NonNullable<typeof r> => r !== null);

  if (rows.length === 0) return null;

  return (
    <table className="min-w-full divide-y divide-white/[0.08] text-sm">
      <thead>
        <tr>
          <th className="py-2 pr-4 text-left font-medium text-ink-500">Component</th>
          <th className="py-2 pr-4 text-right font-medium text-ink-500">Needed</th>
          <th className="py-2 pr-4 text-right font-medium text-ink-500">Available</th>
          <th className="py-2 text-right font-medium text-ink-500">Shortfall</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-white/[0.08]">
        {rows.map((r) => (
          <tr key={r.name}>
            <td className="py-2 pr-4">
              <div className="font-medium text-ink-900">{r.name}</div>
              <div className="text-xs text-ink-500">{r.stockItem}</div>
            </td>
            <td className="py-2 pr-4 text-right text-ink-700">{r.needed}</td>
            <td className="py-2 pr-4 text-right text-ink-700">{r.available}</td>
            <td
              className={cn(
                'py-2 text-right font-medium',
                r.shortfall > 0 ? 'text-rose-300' : 'text-ink-500',
              )}
            >
              {r.shortfall > 0 ? `−${r.shortfall}` : 'OK'}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
};
