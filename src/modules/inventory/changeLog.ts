/**
 * Inventory change history.
 *
 * The audit log already stores everything - who changed what, from which value
 * to which, and why - but the page rendered it as raw JSON snapshots, which is
 * unreadable exactly when it matters (a price you did not expect, a quantity
 * that moved overnight). These are the pure functions behind a readable view:
 * turn one log entry into a sentence, filter the list, and export it.
 *
 * Nothing here writes. The log is append-only by contract.
 */
import type { StockChangeLog } from '@/shared/types';
import { toCsv } from '@/shared/utils/export';
import { formatMoney } from './inventoryQuery';

export interface ChangeLogFilters {
  /** Free text across item, reason, operator and the rendered summary. */
  search: string;
  /** Exact action, or '' for all. */
  action: string;
  /** Exact source, or '' for all. */
  source: string;
  /** Exact field, or '' for all. */
  field: string;
}

export const EMPTY_CHANGE_FILTERS: ChangeLogFilters = {
  search: '',
  action: '',
  source: '',
  field: '',
};

export interface ChangeDetail {
  /** One line describing what happened. */
  summary: string;
  /** The value before, formatted; '' when it does not apply. */
  before: string;
  /** The value after, formatted; '' when it does not apply. */
  after: string;
}

/** Fields worth naming in the history, in the order an operator reads them. */
const DIFF_FIELDS: Array<{ key: string; label: string; kind: 'qty' | 'money' | 'text' | 'bool' }> = [
  { key: 'qty', label: 'Qty', kind: 'qty' },
  { key: 'costPrice', label: 'Cost', kind: 'money' },
  { key: 'sellingPrice', label: 'Selling', kind: 'money' },
  { key: 'mrp', label: 'MRP', kind: 'money' },
  { key: 'minQty', label: 'Min', kind: 'qty' },
  { key: 'maxQty', label: 'Max', kind: 'qty' },
  { key: 'name', label: 'Name', kind: 'text' },
  { key: 'category', label: 'Category', kind: 'text' },
  { key: 'unit', label: 'Unit', kind: 'text' },
  { key: 'location', label: 'Location', kind: 'text' },
  { key: 'active', label: 'Active', kind: 'bool' },
];

function parseSnapshot(raw: string | null): Record<string, unknown> | null {
  if (raw === null || raw === '') return null;
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

function display(field: (typeof DIFF_FIELDS)[number], value: unknown): string {
  if (value === undefined || value === null || value === '') return 'not set';
  if (field.kind === 'money' && Number.isFinite(Number(value))) return formatMoney(Number(value));
  if (field.kind === 'qty') return String(value);
  if (field.kind === 'bool') return value ? 'yes' : 'no';
  return String(value);
}

function truncate(text: string, max = 60): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

/**
 * Reads one entry.
 *
 * Quantity movements store plain numbers, edits store whole JSON snapshots,
 * and older entries may store something else entirely - so every branch has a
 * fallback that shows the raw values rather than pretending to understand.
 */
export function describeChange(log: StockChangeLog): ChangeDetail {
  const beforeObj = parseSnapshot(log.oldValue);
  const afterObj = parseSnapshot(log.newValue);

  if (log.action === 'create') {
    const qty = afterObj?.qty;
    const unit = afterObj?.unit;
    return {
      summary: qty === undefined ? 'Item created' : `Item created · ${qty} ${unit ?? 'units'}`,
      before: '',
      after: qty === undefined ? '' : `${qty} ${unit ?? 'units'}`,
    };
  }

  if (log.action === 'delete') {
    const qty = beforeObj?.qty;
    const unit = beforeObj?.unit;
    return {
      summary: qty === undefined ? 'Item deleted' : `Item deleted · had ${qty} ${unit ?? 'units'}`,
      before: qty === undefined ? '' : `${qty} ${unit ?? 'units'}`,
      after: '',
    };
  }

  if (log.action === 'reset') {
    return { summary: 'Records reset', before: truncate(log.oldValue ?? ''), after: '' };
  }

  // A quantity movement: oldValue/newValue are plain numbers.
  if (log.field === 'qty' && beforeObj === null && afterObj === null && log.oldValue !== null) {
    const before = log.oldValue;
    const after = log.newValue ?? '';
    const sign = log.delta > 0 ? '+' : '';
    return {
      summary: `${log.action === 'in' ? 'Stock in' : log.action === 'out' ? 'Stock out' : 'Quantity'} ${before} → ${after} (${sign}${log.delta})`,
      before,
      after,
    };
  }

  if (beforeObj && afterObj) {
    const parts: string[] = [];
    let beforeText = '';
    let afterText = '';
    for (const field of DIFF_FIELDS) {
      const b = beforeObj[field.key];
      const a = afterObj[field.key];
      if (JSON.stringify(b) === JSON.stringify(a)) continue;
      const bText = display(field, b);
      const aText = display(field, a);
      parts.push(`${field.label} ${bText} → ${aText}`);
      if (!beforeText) beforeText = `${field.label} ${bText}`;
      if (!afterText) afterText = `${field.label} ${aText}`;
    }
    if (parts.length > 0) {
      return { summary: parts.join(' · '), before: beforeText, after: afterText };
    }
    return { summary: 'Details updated', before: '', after: '' };
  }

  return {
    summary: `${log.field} changed`,
    before: truncate(log.oldValue ?? '—'),
    after: truncate(log.newValue ?? '—'),
  };
}

/** Every value of one key, sorted, for building filter dropdowns. */
export function distinctValues(logs: readonly StockChangeLog[], key: 'action' | 'source' | 'field'): string[] {
  return [...new Set(logs.map((l) => l[key]).filter(Boolean))].sort((a, b) => a.localeCompare(b));
}

/** Keeps entries matching every active filter. */
export function filterChangeLogs(
  logs: readonly StockChangeLog[],
  filters: ChangeLogFilters,
): StockChangeLog[] {
  const terms = filters.search.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return logs.filter((log) => {
    if (filters.action && log.action !== filters.action) return false;
    if (filters.source && log.source !== filters.source) return false;
    if (filters.field && log.field !== filters.field) return false;
    if (terms.length === 0) return true;
    const detail = describeChange(log);
    const haystack = [
      log.stockItemName,
      log.reason ?? '',
      log.changedBy,
      log.action,
      log.source,
      log.field,
      detail.summary,
    ]
      .join(' ')
      .toLowerCase();
    return terms.every((t) => haystack.includes(t));
  });
}

export interface ChangeLogStats {
  total: number;
  today: number;
  items: number;
  operators: number;
}

/** Small summary strip for the history page. */
export function changeLogStats(logs: readonly StockChangeLog[], now: Date = new Date()): ChangeLogStats {
  const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const today = logs.filter((l) => {
    const t = Date.parse(l.createdAt);
    return Number.isFinite(t) && t >= startOfDay;
  }).length;
  return {
    total: logs.length,
    today,
    items: new Set(logs.map((l) => l.stockItemId)).size,
    operators: new Set(logs.map((l) => l.changedBy)).size,
  };
}

/** CSV of the history, with the readable summary alongside the raw values. */
export function changeLogCsv(logs: readonly StockChangeLog[]): string {
  const rows = logs.map((log) => {
    const detail = describeChange(log);
    return {
      createdAt: log.createdAt,
      item: log.stockItemName,
      action: log.action,
      field: log.field,
      before: detail.before,
      after: detail.after,
      summary: detail.summary,
      delta: log.delta,
      reason: log.reason ?? '',
      changedBy: log.changedBy,
      source: log.source,
    };
  });
  return toCsv(rows, [
    'createdAt',
    'item',
    'action',
    'field',
    'before',
    'after',
    'summary',
    'delta',
    'reason',
    'changedBy',
    'source',
  ]);
}
