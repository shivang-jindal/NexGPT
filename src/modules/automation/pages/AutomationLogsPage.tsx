import * as React from 'react';
import { ScrollText, Filter } from 'lucide-react';
import { useWorkOSWholesalerStore } from '@/store/workosStore';
import { Badge, Empty, Select, Input } from '@/shared/components/ui';
import { PageBody, PageHeader, Panel } from '@/shared/components/layout/Page';
import { formatRelative } from '@/shared/utils/date';
import { cn } from '@/shared/utils/cn';

/** Read-only audit trail of every rule evaluation. */
export const AutomationLogsPage: React.FC = () => {
  const { automationLogs } = useWorkOSWholesalerStore();
  const [filter, setFilter] = React.useState<'all' | 'matched' | 'unmatched'>('all');
  const [search, setSearch] = React.useState('');

  const q = search.trim().toLowerCase();
  const rows = automationLogs.filter(
    (l) =>
      (filter === 'all' || (filter === 'matched' ? l.matched : !l.matched)) &&
      (!q ||
        l.incoming.toLowerCase().includes(q) ||
        (l.outgoing ?? '').toLowerCase().includes(q) ||
        l.ruleName.toLowerCase().includes(q) ||
        l.phone.includes(q)),
  );

  return (
    <PageBody>
      <PageHeader
        eyebrow="Automation"
        eyebrowIcon={<ScrollText className="h-3.5 w-3.5" />}
        title="Processing Logs"
        description="Every inbound message the engine evaluated, whether or not a rule fired."
      />

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search message, rule, or number…"
          className="h-9 max-w-sm"
        />
        <Select
          value={filter}
          onChange={(e) => setFilter(e.target.value as typeof filter)}
          className="h-9 w-auto"
        >
          <option value="all">All entries</option>
          <option value="matched">Matched only</option>
          <option value="unmatched">Unmatched only</option>
        </Select>
        <span className="ml-auto inline-flex items-center gap-1.5 text-xs text-ink-500">
          <Filter className="h-3.5 w-3.5" />
          {rows.length} of {automationLogs.length}
        </span>
      </div>

      {rows.length === 0 ? (
        <Empty
          title="Nothing logged yet"
          description="Logs appear as soon as automation processes an inbound message."
          icon={<ScrollText className="h-7 w-7" />}
        />
      ) : (
        <Panel bodyClassName="p-0">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-white/[0.08] text-sm">
              <thead className="bg-surface-soft">
                <tr>
                  <th className="px-4 py-2.5 text-left font-medium text-ink-500">When</th>
                  <th className="px-4 py-2.5 text-left font-medium text-ink-500">Rule</th>
                  <th className="px-4 py-2.5 text-left font-medium text-ink-500">Inbound</th>
                  <th className="px-4 py-2.5 text-left font-medium text-ink-500">Action</th>
                  <th className="px-4 py-2.5 text-center font-medium text-ink-500">Result</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.08]">
                {rows.map((l) => (
                  <tr key={l.id} className="align-top hover:bg-surface-soft/60">
                    <td className="whitespace-nowrap px-4 py-3 text-xs text-ink-500">
                      {formatRelative(l.processedAt ?? l.createdAt)}
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-medium text-ink-900">{l.ruleName}</div>
                      <div className="font-mono text-[11px] text-ink-500">{l.phone}</div>
                    </td>
                    <td className="max-w-xs px-4 py-3 text-ink-700">{l.incoming}</td>
                    <td className="px-4 py-3">
                      <Badge variant="muted" size="sm">
                        {l.action.replace('_', ' ')}
                      </Badge>
                      {l.outgoing ? (
                        <p className="mt-1 max-w-xs text-xs text-ink-600">{l.outgoing}</p>
                      ) : null}
                      {l.operatorPrompted ? (
                        <Badge variant="warning" size="sm" className="mt-1">
                          operator prompted
                        </Badge>
                      ) : null}
                    </td>
                    <td className="px-4 py-3 text-center">
                      <span
                        className={cn(
                          'inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium',
                          l.matched
                            ? 'bg-white/[0.10] text-ink-500'
                            : 'bg-night-800 text-ink-500',
                        )}
                      >
                        {l.matched ? 'matched' : 'ignored'}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
      )}
    </PageBody>
  );
};
