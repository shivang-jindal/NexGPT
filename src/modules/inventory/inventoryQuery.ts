/**
 * Pure inventory queries: filtering, valuation and export.
 *
 * Kept out of the page component so the behaviour that decides what a
 * wholesaler sees can be tested without a browser, a store or React.
 */
import type { StockItem } from '@/shared/types';
import { toCsv } from '@/shared/utils/export';

export interface InventoryFilters {
  /** Free text across name, code, category, tags, location and HSN code. */
  search: string;
  /** Category name, or '' for every category. */
  category: string;
  /** Only items at or below their minimum quantity. */
  lowOnly: boolean;
  /** Hide inactive items. */
  activeOnly: boolean;
}

export const EMPTY_FILTERS: InventoryFilters = {
  search: '',
  category: '',
  lowOnly: false,
  activeOnly: true,
};

/**
 * An item is low when it is still in use and has reached its minimum.
 *
 * Inactive items are deliberately excluded: a discontinued line sitting at
 * zero is not something to reorder, and including it would keep the alert
 * count permanently above zero.
 */
export function isLowStock(item: StockItem): boolean {
  return item.active && item.qty <= item.minQty;
}

/** Every term must appear somewhere in the item, in any field. */
export function matchesSearch(item: StockItem, search: string): boolean {
  const terms = search.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (terms.length === 0) return true;
  const haystack = [
    item.name,
    item.code ?? '',
    item.category,
    item.location ?? '',
    item.hsnCode ?? '',
    item.notes ?? '',
    ...(item.tags ?? []),
  ]
    .join(' ')
    .toLowerCase();
  return terms.every((t) => haystack.includes(t));
}

export function filterStockItems(items: StockItem[], filters: InventoryFilters): StockItem[] {
  return items.filter(
    (item) =>
      (!filters.activeOnly || item.active) &&
      (!filters.lowOnly || isLowStock(item)) &&
      (filters.category === '' || item.category === filters.category) &&
      matchesSearch(item, filters.search),
  );
}

/** Distinct categories, sorted, for the filter dropdown. */
export function stockCategories(items: StockItem[]): string[] {
  return [...new Set(items.map((i) => i.category).filter(Boolean))].sort((a, b) =>
    a.localeCompare(b),
  );
}

export interface StockValuation {
  /** Units on hand across active items. */
  units: number;
  /** Units × cost price. */
  costValue: number;
  /** Units × selling price. */
  retailValue: number;
  /** retailValue − costValue; never presented as realised profit. */
  potentialMargin: number;
  /** Active items with no cost price, so the cost total is knowingly partial. */
  unpriced: number;
}

/**
 * What the stock on hand is worth. This is a valuation of quantities at the
 * recorded unit prices, not revenue: nothing here implies a sale happened.
 */
export function stockValuation(items: StockItem[]): StockValuation {
  const active = items.filter((i) => i.active);
  let units = 0;
  let costValue = 0;
  let retailValue = 0;
  let unpriced = 0;
  for (const item of active) {
    units += item.qty;
    costValue += item.qty * (item.costPrice ?? 0);
    retailValue += item.qty * (item.sellingPrice ?? 0);
    if (item.costPrice === undefined) unpriced += 1;
  }
  return {
    units,
    costValue: Math.round(costValue * 100) / 100,
    retailValue: Math.round(retailValue * 100) / 100,
    potentialMargin: Math.round((retailValue - costValue) * 100) / 100,
    unpriced,
  };
}

/** Rupee amount with Indian digit grouping. Presentation only. */
export function formatMoney(amount: number): string {
  return `₹${amount.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
}

export const STOCK_CSV_HEADERS = [  'id',
  'name',
  'code',
  'category',
  'type',
  'unit',
  'qty',
  'minQty',
  'maxQty',
  'costPrice',
  'sellingPrice',
  'mrp',
  'hsnCode',
  'location',
  'tags',
  'active',
  'updatedAt',
] as const;

/** CSV of the rows currently shown, using the shared exporter. */
export function stockCsv(items: StockItem[]): string {
  const rows = items.map((item) => ({
    ...item,
    tags: (item.tags ?? []).join(' | '),
    maxQty: item.maxQty ?? '',
    costPrice: item.costPrice ?? '',
    sellingPrice: item.sellingPrice ?? '',
    mrp: item.mrp ?? '',
    hsnCode: item.hsnCode ?? '',
    location: item.location ?? '',
  }));
  return toCsv(rows, [...STOCK_CSV_HEADERS]);
}
