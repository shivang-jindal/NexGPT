export type InventoryUnit = 'pcs' | 'meters' | 'rolls' | 'kg' | 'dozen' | 'set' | 'box';

export interface StockItemVariant {
  id: string;
  name: string;
  sku?: string;
  qty: number;
  costPrice?: number;
  sellingPrice?: number;
  barcode?: string;
  notes?: string;
}

export interface StockSetComponent {
  id: string;
  name: string;
  qtyPerSet: number;
  unit: InventoryUnit;
  linkedStockItemId?: string;
}

export interface StockItem {
  id: string;
  name: string;
  code?: string;
  category: string;
  type: 'single' | 'set';
  unit: InventoryUnit;
  qty: number;
  minQty: number;
  maxQty?: number;
  costPrice?: number;
  sellingPrice?: number;
  mrp?: number;
  hsnCode?: string;
  location?: string;
  tags: string[];
  variants?: StockItemVariant[];
  components?: StockSetComponent[];
  active: boolean;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export type StockChangeAction =
  | 'create'
  | 'update'
  | 'adjust'
  | 'in'
  | 'out'
  | 'transfer'
  | 'delete'
  | 'reset'
  | 'reorder_flag';

export type StockChangeField =
  | 'qty'
  | 'name'
  | 'price'
  | 'minQty'
  | 'unit'
  | 'category'
  | 'active'
  | 'variant'
  | 'other';

export interface StockChangeLog {
  id: string;
  stockItemId: string;
  stockItemName: string;
  action: StockChangeAction;
  field: StockChangeField;
  oldValue: string | null;
  newValue: string | null;
  delta: number;
  reason?: string;
  changedBy: string;
  source:
    | 'manual'
    | 'auto_deduction'
    | 'import'
    | 'bulk_edit'
    | 'whatsapp_auto_reply'
    | 'purchase'
    | 'system';
  meta?: Record<string, any>;
  createdAt: string;
}

/* -------------------------------------------------------------------------- */
/* Restock queue                                                              */
/* -------------------------------------------------------------------------- */

/**
 * Life of one restock entry:
 *
 *   needed  → ordered → received
 *      ↘        ↘
 *       cancelled (terminal)
 *
 * `received` and `cancelled` are terminal; an entry in either state is history
 * and can only be removed. Keeping the states explicit is what stops the queue
 * from being a second, silently divergent copy of the stock table.
 */
export type RestockStatus = 'needed' | 'ordered' | 'received' | 'cancelled';

export interface RestockEntry {
  id: string;
  stockItemId: string;
  /** Snapshot of the name at queue time, so a deleted item is still readable. */
  stockItemName: string;
  unit: InventoryUnit;
  /** How many units to buy. Editable while the entry is still needed. */
  qty: number;
  status: RestockStatus;
  supplier?: string;
  note?: string;
  createdAt: string;
  updatedAt: string;
  orderedAt?: string;
  receivedAt?: string;
  /** Units actually added to stock on receipt. */
  receivedQty?: number;
}
