/**
 * Stockout forecast.
 *
 * The restock queue answers "what did we decide to buy". This module answers
 * the question before it: **when will this actually run out**, from the stock
 * movements already recorded in the audit log.
 *
 * ## What it deliberately is not
 *
 * It is not a demand model. There is no sales ledger in this app, so the only
 * honest signal is how fast units have left stock recently. That signal is
 * reported with the window it was measured over, the number of movements it
 * saw, and a confidence label - never as a precise promise. A shop with two
 * days of history gets a low-confidence estimate, not a confident one.
 *
 * ## Why the denominator is the observed span, not the window
 *
 * Dividing units out by a fixed 30 days would understate a shop that has only
 * been recording for three days (3 units out in 3 days is 1/day, not 0.1/day),
 * and would let one old sale dominate forever. The span runs from the earliest
 * quantity record for the item inside the window to now, clamped to the window
 * and to at least one day.
 */
import type { RestockEntry, StockChangeLog, StockItem } from '@/shared/types';
import { activeEntryFor } from './restock';

const MS_PER_DAY = 86_400_000;

/** How far back movements are read. Older outflow says little about now. */
export const FORECAST_WINDOW_DAYS = 30;

/** How many days a purchase normally takes to arrive. */
export const DEFAULT_LEAD_TIME_DAYS = 7;

/** Days of cover a purchase should leave after it arrives. */
export const DEFAULT_REVIEW_DAYS = 14;

/** Days of cover after which an item is no longer interesting. */
export const FORECAST_HORIZON_DAYS = 30;

export type ForecastConfidence = 'none' | 'low' | 'medium' | 'high';
export type ForecastUrgency = 'out' | 'critical' | 'soon' | 'watch' | 'healthy';

export interface ConsumptionEstimate {
  stockItemId: string;
  /** Units that left stock inside the window. */
  unitsOut: number;
  /** How many outflow movements produced that number. */
  movements: number;
  /** Days actually observed; the denominator behind `perDay`. */
  observedDays: number;
  /** Units per day. Zero when there is nothing to go on. */
  perDay: number;
  firstAt?: string;
  lastAt?: string;
  confidence: ForecastConfidence;
}

export interface StockForecast {
  stockItemId: string;
  name: string;
  unit: StockItem['unit'];
  qty: number;
  minQty: number;
  /** Units per day, from `consumptionEstimate`. */
  perDay: number;
  /** Days until stock reaches zero, or null when no rate is known. */
  daysOfCover: number | null;
  /** Projected date stock reaches zero, or null when no rate is known. */
  stockoutAt: string | null;
  urgency: ForecastUrgency;
  confidence: ForecastConfidence;
  movements: number;
  /** True when an open restock entry already covers this item. */
  queued: boolean;
  /** Suggested purchase quantity for the configured lead and review time. */
  suggestedQty: number;
}

export interface ForecastOptions {
  now?: Date | string;
  windowDays?: number;
  leadTimeDays?: number;
  reviewDays?: number;
}

function toMs(value: string | Date | undefined): number {
  if (value === undefined) return NaN;
  const t = value instanceof Date ? value.getTime() : Date.parse(value);
  return Number.isFinite(t) ? t : NaN;
}

function nowMsOf(options: ForecastOptions): number {
  const t = toMs(options.now ?? new Date());
  return Number.isFinite(t) ? t : Date.now();
}

/**
 * How fast units have been leaving one item's stock.
 *
 * Counts only real outflow: negative quantity deltas from ordinary movements.
 * A deleted or reset item is excluded because its quantity did not leave
 * through trade - the record itself went away - and receiving stock is a
 * positive delta, so it never reduces the rate.
 */
export function consumptionEstimate(
  logs: readonly StockChangeLog[],
  stockItemId: string,
  options: ForecastOptions = {},
): ConsumptionEstimate {
  const nowMs = nowMsOf(options);
  const windowDays = Math.max(1, options.windowDays ?? FORECAST_WINDOW_DAYS);
  const since = nowMs - windowDays * MS_PER_DAY;

  const relevant = logs.filter((log) => {
    if (log.stockItemId !== stockItemId) return false;
    if (log.field !== 'qty') return false;
    if (log.action === 'delete' || log.action === 'reset') return false;
    const at = toMs(log.createdAt);
    return Number.isFinite(at) && at >= since && at <= nowMs;
  });

  if (relevant.length === 0) {
    return {
      stockItemId,
      unitsOut: 0,
      movements: 0,
      observedDays: windowDays,
      perDay: 0,
      confidence: 'none',
    };
  }

  // Observation starts at the earliest quantity record for the item in the
  // window - including receipts - because that is when this machine began
  // seeing the item's movements at all. Using the first outflow instead would
  // ignore a long quiet stretch and overstate the rate.
  const times = relevant.map((l) => toMs(l.createdAt)).sort((a, b) => a - b);
  const firstMs = times[0];
  const lastMs = times[times.length - 1];
  const observedDays = Math.max(1, Math.min(windowDays, (nowMs - firstMs) / MS_PER_DAY));

  const outflows = relevant.filter((l) => l.delta < 0);
  const unitsOut = outflows.reduce((sum, l) => sum + Math.abs(l.delta), 0);
  const movements = outflows.length;
  const perDay = unitsOut / observedDays;

  // Confidence is about evidence, not about how alarming the number is.
  // A short span or a handful of movements can be one big sale, not a trend.
  const confidence: ForecastConfidence =
    movements === 0
      ? 'none'
      : movements >= 8 && observedDays >= 14
        ? 'high'
        : movements >= 3 && observedDays >= 7
          ? 'medium'
          : 'low';

  return {
    stockItemId,
    unitsOut,
    movements,
    observedDays: Math.round(observedDays * 10) / 10,
    perDay,
    firstAt: new Date(firstMs).toISOString(),
    lastAt: new Date(lastMs).toISOString(),
    confidence,
  };
}

/** Days until stock reaches zero at this rate; null when nothing is moving. */
export function daysOfCover(qty: number, perDay: number): number | null {
  if (!(perDay > 0)) return null;
  return Math.max(0, qty) / perDay;
}

/** Human label for a cover estimate. Never claims more precision than there is. */
export function formatDaysOfCover(days: number | null): string {
  if (days === null) return 'cover unknown';
  if (days <= 0) return 'out now';
  if (days < 1) return 'less than a day';
  const rounded = Math.round(days);
  return `${rounded} day${rounded === 1 ? '' : 's'}`;
}

function urgencyOf(qty: number, days: number | null, leadTimeDays: number): ForecastUrgency {
  if (qty <= 0) return 'out';
  if (days === null) return 'healthy';
  if (days <= leadTimeDays) return 'critical';
  if (days <= leadTimeDays * 2) return 'soon';
  if (days <= FORECAST_HORIZON_DAYS) return 'watch';
  return 'healthy';
}

const URGENCY_RANK: Record<ForecastUrgency, number> = {
  out: 0,
  critical: 1,
  soon: 2,
  watch: 3,
  healthy: 4,
};

/**
 * Ranked items that will need buying, soonest stockout first.
 *
 * Only active items with recorded outflow are returned. An item with no
 * movement cannot be forecast - the low-stock list already covers the case
 * where it is simply below its minimum, and inventing a rate for it would be
 * worse than saying nothing.
 */
export function forecastRestock(
  items: readonly StockItem[],
  entries: readonly RestockEntry[],
  logs: readonly StockChangeLog[],
  options: ForecastOptions = {},
): StockForecast[] {
  const nowMs = nowMsOf(options);
  const leadTimeDays = Math.max(1, options.leadTimeDays ?? DEFAULT_LEAD_TIME_DAYS);
  const reviewDays = Math.max(0, options.reviewDays ?? DEFAULT_REVIEW_DAYS);

  const rows: StockForecast[] = [];
  for (const item of items) {
    if (!item.active) continue;
    const estimate = consumptionEstimate(logs, item.id, options);
    if (estimate.perDay <= 0) continue;

    const days = daysOfCover(item.qty, estimate.perDay);
    const urgency = urgencyOf(item.qty, days, leadTimeDays);
    if (urgency === 'healthy') continue;

    // Enough to survive the lead time and still have a trading buffer, less
    // what is on hand. The shelf maximum, when the operator set one, is their
    // own capacity limit and wins over the computed target.
    const target = Math.ceil(estimate.perDay * (leadTimeDays + reviewDays));
    let suggestedQty = Math.max(1, target - item.qty);
    if (item.maxQty !== undefined && item.maxQty > 0) {
      suggestedQty = Math.max(1, Math.min(suggestedQty, item.maxQty - item.qty));
    }

    rows.push({
      stockItemId: item.id,
      name: item.name,
      unit: item.unit,
      qty: item.qty,
      minQty: item.minQty,
      perDay: estimate.perDay,
      daysOfCover: days,
      stockoutAt:
        days === null ? null : new Date(nowMs + days * MS_PER_DAY).toISOString(),
      urgency,
      confidence: estimate.confidence,
      movements: estimate.movements,
      queued: activeEntryFor(entries, item.id) !== undefined,
      suggestedQty,
    });
  }

  return rows.sort(
    (a, b) =>
      URGENCY_RANK[a.urgency] - URGENCY_RANK[b.urgency] ||
      (a.daysOfCover ?? Number.POSITIVE_INFINITY) - (b.daysOfCover ?? Number.POSITIVE_INFINITY) ||
      a.name.localeCompare(b.name),
  );
}

export interface ForecastSummary {
  out: number;
  critical: number;
  soon: number;
  watch: number;
  /** The soonest projected stockout across all rows, ISO, or null. */
  nextStockoutAt: string | null;
}

export function summariseForecast(rows: readonly StockForecast[]): ForecastSummary {
  const dated = rows
    .map((r) => r.stockoutAt)
    .filter((v): v is string => v !== null)
    .sort();
  return {
    out: rows.filter((r) => r.urgency === 'out').length,
    critical: rows.filter((r) => r.urgency === 'critical').length,
    soon: rows.filter((r) => r.urgency === 'soon').length,
    watch: rows.filter((r) => r.urgency === 'watch').length,
    nextStockoutAt: dated[0] ?? null,
  };
}
