/**
 * Restock queue rules.
 *
 * The queue exists because a low-stock alert is a symptom, not a decision:
 * somebody has to decide how many to buy, from whom, and whether it arrived.
 * These are the pure rules behind that decision. The store owns the mutations
 * and the inventory audit log; this module owns what is *true* about an entry.
 */
import type { RestockEntry, RestockStatus, StockItem } from '@/shared/types';

/** Statuses that still represent open work (an item on the list). */
export const ACTIVE_RESTOCK_STATUSES: readonly RestockStatus[] = ['needed', 'ordered'];

export function isActiveRestock(entry: RestockEntry): boolean {
  return entry.status === 'needed' || entry.status === 'ordered';
}

/**
 * How many units to suggest buying.
 *
 * Prefer topping up to `maxQty` when the item defines one, because that is the
 * operator's own stated shelf capacity. Otherwise aim at twice the minimum,
 * which leaves room to trade before the next alert. Always at least one, so a
 * suggestion is never "order nothing".
 */
export function suggestReorderQty(item: StockItem): number {
  const target =
    item.maxQty !== undefined && item.maxQty > item.minQty
      ? item.maxQty
      : Math.max(item.minQty * 2, item.minQty + 1);
  return Math.max(1, Math.ceil(target - item.qty));
}

/** The open entry for an item, if it is already on the list. */
export function activeEntryFor(
  entries: readonly RestockEntry[],
  stockItemId: string,
): RestockEntry | undefined {
  return entries.find((e) => e.stockItemId === stockItemId && isActiveRestock(e));
}

/**
 * Low-stock items that are not already queued.
 *
 * This is what the "suggestions" list shows, and what "queue all" acts on.
 */
export function restockCandidates(
  items: readonly StockItem[],
  entries: readonly RestockEntry[],
): StockItem[] {
  return items
    .filter((i) => i.active && i.qty <= i.minQty)
    .filter((i) => !activeEntryFor(entries, i.id))
    .sort((a, b) => a.qty - b.qty || a.name.localeCompare(b.name));
}

export interface RestockSummary {
  /** Open lines waiting to be ordered. */
  needed: number;
  /** Open lines already ordered. */
  ordered: number;
  unitsNeeded: number;
  unitsOrdered: number;
  /**
   * Units × recorded cost price for open lines. Entries whose item has no
   * cost price contribute nothing and are counted in `unpriced`.
   */
  estimatedCost: number;
  /** Open lines with no cost price, so the estimate is knowingly partial. */
  unpriced: number;
}

export function summariseRestock(
  entries: readonly RestockEntry[],
  items: readonly StockItem[],
): RestockSummary {
  const byId = new Map(items.map((i) => [i.id, i]));
  let needed = 0;
  let ordered = 0;
  let unitsNeeded = 0;
  let unitsOrdered = 0;
  let estimatedCost = 0;
  let unpriced = 0;

  for (const entry of entries) {
    if (entry.status !== 'needed' && entry.status !== 'ordered') continue;
    const item = byId.get(entry.stockItemId);
    if (entry.status === 'needed') {
      needed += 1;
      unitsNeeded += entry.qty;
    } else {
      ordered += 1;
      unitsOrdered += entry.qty;
    }
    if (item?.costPrice !== undefined) estimatedCost += entry.qty * item.costPrice;
    else unpriced += 1;
  }

  return {
    needed,
    ordered,
    unitsNeeded,
    unitsOrdered,
    estimatedCost: Math.round(estimatedCost * 100) / 100,
    unpriced,
  };
}

const TRANSITIONS: Record<RestockStatus, readonly RestockStatus[]> = {
  needed: ['ordered', 'cancelled'],
  ordered: ['received', 'cancelled'],
  received: [],
  cancelled: [],
};

/** Terminal states are history: they cannot be reopened, only removed. */
export function canTransition(from: RestockStatus, to: RestockStatus): boolean {
  return TRANSITIONS[from].includes(to);
}

/** The quantity actually received: explicit value when valid, else the ordered amount. */
export function resolveReceivedQty(entry: RestockEntry, requested?: number): number {
  if (requested === undefined || !Number.isFinite(requested)) return entry.qty;
  return Math.max(0, Math.floor(requested));
}
