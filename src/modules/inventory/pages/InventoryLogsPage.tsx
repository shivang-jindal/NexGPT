/**
 * Inventory change history.
 *
 * The audit log is the reason a wholesaler can trust the stock number, but a
 * table of raw JSON snapshots is not an answer to "who changed this and why".
 * This page renders each entry as a sentence, lets the operator narrow to one
 * item, operator, action or source, and exports exactly what is on screen.
 *
 * The log itself is append-only: nothing here edits or deletes an entry.
 */
import * as React from 'react';
import { History, Download, Search, X } from 'lucide-react';
import { Badge, Button, Input, Select, StatCard } from '@/shared/components/ui';
import { PageBody, PageHeader, Panel } from '@/shared/components/layout/Page';
import { useWorkOSWholesalerStore } from '@/store/workosStore';
import { downloadText } from '@/shared/utils/download';
import { cn } from '@/shared/utils/cn';
import {
  EMPTY_CHANGE_FILTERS,
  changeLogCsv,
  changeLogStats,
  describeChange,
  distinctValues,
  filterChangeLogs,
  type ChangeLogFilters,
} from '../changeLog';

const ACTION_TONE: Record<string, 'muted' | 'info' | 'success' | 'danger' | 'warning'> = {
  create: 'success',
  update: 'info',
  in: 'success',
  out: 'warning',
  adjust: 'info',
  transfer: 'info',
  delete: 'danger',
  reset: 'danger',
  reorder_flag: 'warning',
};

export const InventoryLogsPage: React.FC = () => {
  const stockChangeLogs = useWorkOSWholesalerStore((s) => s.stockChangeLogs);
  const [filters, setFilters] = React.useState<ChangeLogFilters>(EMPTY_CHANGE_FILTERS);

  const stats = React.useMemo(() => changeLogStats(stockChangeLogs), [stockChangeLogs]);
  const actions = React.useMemo(() => distinctValues(stockChangeLogs, 'action'), [stockChangeLogs]);
  const sources = React.useMemo(() => distinctValues(stockChangeLogs, 'source'), [stockChangeLogs]);
  const fields = React.useMemo(() => distinctValues(stockChangeLogs, 'field'), [stockChangeLogs]);

  // Newest first: the reason you open this page is almost always a recent
  // surprise, so the default order is the useful one.
  const rows = React.useMemo(
    () =>
      filterChangeLogs(stockChangeLogs, filters).sort((a, b) =>
        b.createdAt.localeCompare(a.createdAt),
      ),
    [stockChangeLogs, filters],
  );

  const dirty = (Object.keys(filters) as Array<keyof ChangeLogFilters>).some(
    (k) => filters[k] !== EMPTY_CHANGE_FILTERS[k],
  );

  return (
    <PageBody>
      <PageHeader
        eyebrow="Inventory"
        eyebrowIcon={<History className="h-3.5 w-3.5" />}
        title="Change history"
        description="Every stock change, who made it, and why. Append-only: entries are never edited or removed."
        actions={
          <Button
            size="sm"
            variant="secondary"
            leftIcon={<Download className="h-4 w-4" />}
            onClick={() =>
              downloadText(
                `stock-changes-${new Date().toISOString().slice(0, 10)}.csv`,
                changeLogCsv(rows),
              )
            }
            disabled={rows.length === 0}
          >
            Export CSV
          </Button>
        }
      />

      <section className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <StatCard label="Entries" value={stats.total} icon={<History className="h-4 w-4" />} />
        <StatCard label="Today" value={stats.today} tone={stats.today ? 'info' : undefined} />
        <StatCard label="Items touched" value={stats.items} />
        <StatCard label="Operators" value={stats.operators} hint="Distinct names in the log" />
      </section>

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Input
          value={filters.search}
          onChange={(e) => setFilters((f) => ({ ...f, search: e.target.value }))}
          placeholder="Search item, reason, operator or change…"
          leftAddon={<Search className="h-4 w-4" />}
          className="h-9 max-w-md flex-1"
          aria-label="Search change history"
        />
        <Select
          value={filters.action}
          onChange={(e) => setFilters((f) => ({ ...f, action: e.target.value }))}
          aria-label="Filter by action"
          className="h-9 w-auto"
        >
          <option value="">All actions</option>
          {actions.map((a) => (
            <option key={a} value={a}>
              {a}
            </option>
          ))}
        </Select>
        <Select
          value={filters.source}
          onChange={(e) => setFilters((f) => ({ ...f, source: e.target.value }))}
          aria-label="Filter by source"
          className="h-9 w-auto"
        >
          <option value="">All sources</option>
          {sources.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </Select>
        <Select
          value={filters.field}
          onChange={(e) => setFilters((f) => ({ ...f, field: e.target.value }))}
          aria-label="Filter by field"
          className="h-9 w-auto"
        >
          <option value="">All fields</option>
          {fields.map((v) => (
            <option key={v} value={v}>
              {v}
            </option>
          ))}
        </Select>
        {dirty ? (
          <Button
            size="sm"
            variant="ghost"
            leftIcon={<X className="h-3.5 w-3.5" />}
            onClick={() => setFilters(EMPTY_CHANGE_FILTERS)}
          >
            Clear
          </Button>
        ) : null}
        <span className="ml-auto text-xs text-ink-500">
          {rows.length} of {stockChangeLogs.length} entries
        </span>
      </div>

      <Panel bodyClassName="p-0">
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-white/[0.08] text-sm">
            <thead className="bg-surface-soft">
              <tr>
                <th className="px-4 py-3 text-left font-medium text-ink-500">When</th>
                <th className="px-4 py-3 text-left font-medium text-ink-500">Item</th>
                <th className="px-4 py-3 text-left font-medium text-ink-500">What changed</th>
                <th className="px-4 py-3 text-right font-medium text-ink-500">Delta</th>
                <th className="px-4 py-3 text-left font-medium text-ink-500">Reason</th>
                <th className="px-4 py-3 text-left font-medium text-ink-500">By</th>
                <th className="px-4 py-3 text-left font-medium text-ink-500">Source</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.08]">
              {rows.map((log) => {
                const detail = describeChange(log);
                return (
                  <tr
                    key={log.id}
                    className="hover:bg-surface-soft/60"
                    title={
                      log.oldValue || log.newValue
                        ? `Before: ${log.oldValue ?? '—'}\nAfter: ${log.newValue ?? '—'}`
                        : undefined
                    }
                  >
                    <td className="whitespace-nowrap px-4 py-3 text-ink-600">
                      {new Date(log.createdAt).toLocaleString()}
                    </td>
                    <td className="px-4 py-3 font-medium text-ink-900">
                      <span className="block max-w-[14rem] truncate" title={log.stockItemName}>
                        {log.stockItemName}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-ink-700">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge variant={ACTION_TONE[log.action] ?? 'muted'} size="sm">
                          {log.action}
                        </Badge>
                        <span className="min-w-0 break-words">{detail.summary}</span>
                      </div>
                    </td>
                    <td
                      className={cn(
                        'px-4 py-3 text-right font-semibold',
                        log.delta > 0 ? 'text-emerald-300' : log.delta < 0 ? 'text-rose-300' : 'text-ink-500',
                      )}
                    >
                      {log.delta > 0 ? `+${log.delta}` : log.delta}
                    </td>
                    <td className="max-w-[16rem] px-4 py-3 text-ink-600">
                      <span className="line-clamp-2" title={log.reason}>
                        {log.reason || '—'}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-ink-600">{log.changedBy}</td>
                    <td className="px-4 py-3">
                      <Badge variant="muted" size="sm">
                        {log.source}
                      </Badge>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {rows.length === 0 ? (
            <div className="p-10 text-center">
              <History className="mx-auto h-7 w-7 text-ink-600" />
              <p className="mt-2 font-medium text-ink-900">
                {stockChangeLogs.length === 0 ? 'No stock changes recorded yet.' : 'No entries match these filters.'}
              </p>
              <p className="mx-auto mt-1 max-w-md text-sm text-ink-500">
                {stockChangeLogs.length === 0
                  ? 'Every create, edit, adjustment and restock receipt appears here automatically.'
                  : 'Clear the search or the filters to see the rest of the log.'}
              </p>
            </div>
          ) : null}
        </div>
      </Panel>
    </PageBody>
  );
};
