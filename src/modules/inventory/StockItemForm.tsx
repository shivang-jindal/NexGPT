/**
 * Create / edit one stock item.
 *
 * The inventory table used to be read-only apart from -1/+1 buttons, even
 * though the store already supported full records. This form is the missing
 * write path: every field the model carries is editable, and a quantity change
 * goes through `updateStockItem`, which writes the audit entry.
 */
import * as React from 'react';
import { Badge, Button, Input, Modal, Select, Textarea } from '@/shared/components/ui';
import { TypedConfirm } from '@/shared/components/TypedConfirm';
import { useWorkOSWholesalerStore } from '@/store/workosStore';
import type { InventoryUnit, StockItem } from '@/shared/types';

const UNITS: InventoryUnit[] = ['pcs', 'meters', 'rolls', 'kg', 'dozen', 'set', 'box'];

interface Draft {
  name: string;
  code: string;
  category: string;
  type: StockItem['type'];
  unit: InventoryUnit;
  qty: string;
  minQty: string;
  maxQty: string;
  costPrice: string;
  sellingPrice: string;
  mrp: string;
  hsnCode: string;
  location: string;
  tags: string;
  notes: string;
  active: boolean;
}

function draftFrom(item?: StockItem | null): Draft {
  return {
    name: item?.name ?? '',
    code: item?.code ?? '',
    category: item?.category ?? 'Other',
    type: item?.type ?? 'single',
    unit: item?.unit ?? 'pcs',
    qty: item === undefined || item === null ? '0' : String(item.qty),
    minQty: item ? String(item.minQty) : '0',
    maxQty: item?.maxQty === undefined ? '' : String(item.maxQty),
    costPrice: item?.costPrice === undefined ? '' : String(item.costPrice),
    sellingPrice: item?.sellingPrice === undefined ? '' : String(item.sellingPrice),
    mrp: item?.mrp === undefined ? '' : String(item.mrp),
    hsnCode: item?.hsnCode ?? '',
    location: item?.location ?? '',
    tags: (item?.tags ?? []).join(', '),
    notes: item?.notes ?? '',
    active: item?.active ?? true,
  };
}

/** Empty input means "not set", not zero: a missing price is not a price of 0. */
function optionalNumber(value: string): number | undefined {
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  const n = Number(trimmed);
  return Number.isFinite(n) ? n : undefined;
}

function requiredNumber(value: string, fallback = 0): number {
  const n = optionalNumber(value);
  return n === undefined ? fallback : n;
}

export interface StockItemFormProps {
  open: boolean;
  /** The item being edited, or null/undefined to create one. */
  item?: StockItem | null;
  onClose: () => void;
}

export const StockItemForm: React.FC<StockItemFormProps> = ({ open, item, onClose }) => {
  const addStockItem = useWorkOSWholesalerStore((s) => s.addStockItem);
  const updateStockItem = useWorkOSWholesalerStore((s) => s.updateStockItem);
  const deleteStockItem = useWorkOSWholesalerStore((s) => s.deleteStockItem);
  const pushToast = useWorkOSWholesalerStore((s) => s.pushToast);
  const [draft, setDraft] = React.useState<Draft>(() => draftFrom(item));
  const [error, setError] = React.useState('');

  // Reset whenever a different item (or "new") opens the same mounted modal.
  const openedFor = item?.id ?? 'new';
  const lastOpened = React.useRef<string | null>(null);
  React.useEffect(() => {
    if (!open) {
      lastOpened.current = null;
      return;
    }
    if (lastOpened.current === openedFor) return;
    lastOpened.current = openedFor;
    setDraft(draftFrom(item));
    setError('');
  }, [open, openedFor, item]);

  const set = <K extends keyof Draft>(key: K, value: Draft[K]) =>
    setDraft((prev) => ({ ...prev, [key]: value }));

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const name = draft.name.trim();
    if (!name) {
      setError('A name is required.');
      return;
    }
    const qty = Math.max(0, requiredNumber(draft.qty));
    const minQty = Math.max(0, requiredNumber(draft.minQty));
    const maxQty = optionalNumber(draft.maxQty);
    if (maxQty !== undefined && maxQty < minQty) {
      setError('Maximum quantity cannot be below the minimum.');
      return;
    }
    const patch: Partial<StockItem> = {
      name,
      code: draft.code.trim() || undefined,
      category: draft.category.trim() || 'Other',
      type: draft.type,
      unit: draft.unit,
      qty,
      minQty,
      maxQty,
      costPrice: optionalNumber(draft.costPrice),
      sellingPrice: optionalNumber(draft.sellingPrice),
      mrp: optionalNumber(draft.mrp),
      hsnCode: draft.hsnCode.trim() || undefined,
      location: draft.location.trim() || undefined,
      tags: draft.tags
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean),
      notes: draft.notes.trim() || undefined,
      active: draft.active,
    };

    if (item) {
      updateStockItem(item.id, patch, 'Edited from the inventory page');
      pushToast({ kind: 'success', title: 'Stock item updated', body: name });
    } else {
      addStockItem(patch);
      pushToast({ kind: 'success', title: 'Stock item added', body: name });
    }
    onClose();
  };

  const remove = () => {
    if (!item) return;
    deleteStockItem(item.id, 'Deleted from the inventory page');
    pushToast({ kind: 'warning', title: 'Stock item deleted', body: item.name });
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={item ? `Edit ${item.name}` : 'New stock item'}
      description="Quantities and prices are recorded in the append-only stock log."
      size="lg"
    >
      <form onSubmit={submit} className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Input label="Name" value={draft.name} onChange={(e) => set('name', e.target.value)} required />
          <Input
            label="Code / SKU"
            value={draft.code}
            onChange={(e) => set('code', e.target.value)}
            hint="Shown in search and exports."
          />
          <Input
            label="Category"
            value={draft.category}
            onChange={(e) => set('category', e.target.value)}
          />
          <div>
            <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-ink-500">
              Type
            </label>
            <Select value={draft.type} onChange={(e) => set('type', e.target.value as StockItem['type'])}>
              <option value="single">Single item</option>
              <option value="set">Set / composite</option>
            </Select>
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-ink-500">
              Unit
            </label>
            <Select value={draft.unit} onChange={(e) => set('unit', e.target.value as InventoryUnit)}>
              {UNITS.map((u) => (
                <option key={u} value={u}>
                  {u}
                </option>
              ))}
            </Select>
          </div>
          <Input
            label="Location"
            value={draft.location}
            onChange={(e) => set('location', e.target.value)}
            placeholder="Rack A"
          />
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          <Input label="Quantity on hand" type="number" min={0} value={draft.qty} onChange={(e) => set('qty', e.target.value)} />
          <Input label="Minimum (alert level)" type="number" min={0} value={draft.minQty} onChange={(e) => set('minQty', e.target.value)} />
          <Input
            label="Maximum (shelf capacity)"
            type="number"
            min={0}
            value={draft.maxQty}
            onChange={(e) => set('maxQty', e.target.value)}
            hint="Used to suggest reorder quantities."
          />
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          <Input label="Cost price" type="number" min={0} step="0.01" value={draft.costPrice} onChange={(e) => set('costPrice', e.target.value)} />
          <Input label="Selling price" type="number" min={0} step="0.01" value={draft.sellingPrice} onChange={(e) => set('sellingPrice', e.target.value)} />
          <Input label="MRP" type="number" min={0} step="0.01" value={draft.mrp} onChange={(e) => set('mrp', e.target.value)} />
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <Input label="HSN code" value={draft.hsnCode} onChange={(e) => set('hsnCode', e.target.value)} placeholder="6104.39" />
          <Input
            label="Tags"
            value={draft.tags}
            onChange={(e) => set('tags', e.target.value)}
            placeholder="cotton, mixed"
            hint="Comma separated."
          />
        </div>

        <Textarea label="Notes" rows={2} value={draft.notes} onChange={(e) => set('notes', e.target.value)} />

        <label className="flex cursor-pointer items-center gap-2 text-sm text-ink-700">
          <input
            type="checkbox"
            checked={draft.active}
            onChange={(e) => set('active', e.target.checked)}
            className="h-4 w-4 rounded border-white/[0.14] text-brand-600 focus:ring-brand-500/40"
          />
          Active (included in stock alerts and suggestions)
        </label>

        {error ? <p className="text-xs text-rose-300">{error}</p> : null}

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          {item ? (
            <div className="flex items-center gap-2">
              <TypedConfirm
                label="Delete item"
                consequence={`${item.name} is removed from stock. Its past changes stay in the audit log, but the item itself cannot be restored from here.`}
                phrase="delete"
                onConfirm={remove}
              />
              <Badge variant="muted" size="sm">
                logs are kept
              </Badge>
            </div>
          ) : (
            <span />
          )}
          <div className="flex gap-2">
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit">{item ? 'Save changes' : 'Add item'}</Button>
          </div>
        </div>
      </form>
    </Modal>
  );
};
