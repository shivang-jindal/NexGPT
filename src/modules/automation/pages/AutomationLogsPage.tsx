/**
 * The WhatsApp engine's own decision log.
 *
 * This used to read a seeded local array that nothing ever appended to - a log
 * screen that could never show a new log. The engine now writes every inbound
 * evaluation (match, no-match, cooldown, operator prompt, send, failure) to a
 * file in the sidecar's data directory, and this page reads it back over the
 * backend API. When the backend is not running the page says so instead of
 * showing stale demo rows.
 */
import * as React from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, Filter, RefreshCw, ScrollText } from 'lucide-react';
import { Badge, Button, Empty, Input, Select } from '@/shared/components/ui';
import { PageBody, PageHeader, Panel } from '@/shared/components/layout/Page';
import { formatRelative } from '@/shared/utils/date';
import { formatDisplay } from '@/shared/utils/phone';
import { describeEngineReason, readEngine, type EngineLogEntry } from '../engine';

type Filter = 'all' | 'matched' | 'unmatched' | 'operator' | 'sent' | 'failed';

/** One row's outcome, derived from the recorded fields rather than guessed. */
export function outcomeOf(entry: EngineLogEntry): 'sent' | 'operator' | 'failed' | 'matched' | 'unmatched' {
  if (entry.sent) return 'sent';
  if (entry.operatorRequired) return 'operator';
  if (entry.error) return 'failed';
  return entry.matched ? 'matched' : 'unmatched';
}

const OUTCOME_TONE = {
  sent: 'success',
  operator: 'warning',
  failed: 'danger',
  matched: 'info',
  unmatched: 'muted',
} as const;

export const AutomationLogsPage: React.FC = () => {
  const [entries, setEntries] = React.useState<EngineLogEntry[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState('');
  const [filter, setFilter] = React.useState<Filter>('all');
  const [search, setSearch] = React.useState('');

  const refresh = React.useCallback(async () => {
    setLoading(true);
    const result = await readEngine();
    if (result.ok) {
      setEntries(result.value.recent);
      setError('');
    } else {
      setEntries([]);
      setError(result.error);
    }
    setLoading(false);
  }, []);

  React.useEffect(() => {
    void refresh();
  }, [refresh]);

  const q = search.trim().toLowerCase();
  const rows = entries.filter((entry) => {
    const outcome = outcomeOf(entry);
    const filterOk =
      filter === 'all' ||
      (filter === 'matched' && Boolean(entry.matched)) ||
      (filter === 'unmatched' && !entry.matched) ||
      (filter === 'operator' && outcome === 'operator') ||
      (filter === 'sent' && outcome === 'sent') ||
      (filter === 'failed' && outcome === 'failed');
    if (!filterOk) return false;
    if (!q) return true;
    return [entry.body, entry.from, entry.ruleName ?? '', entry.reply ?? '', entry.error ?? '']
      .join(' ')
      .toLowerCase()
      .includes(q);
  });

  return (
    <PageBody>
      <PageHeader
        eyebrow="Automation"
        eyebrowIcon={<ScrollText className="h-3.5 w-3.5" />}
        title="Processing Logs"
        description="Every inbound message the WhatsApp engine evaluated, whether or not a rule fired."
        actions={
          <Button
            size="sm"
            variant="secondary"
            leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
            loading={loading}
            onClick={() => void refresh()}
          >
            Refresh
          </Button>
        }
      />

      {error ? (
        <div className="mb-4 flex items-start gap-3 rounded-xl border border-amber-500/30 bg-amber-500/[0.06] p-4">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
          <div>
            <p className="text-sm font-medium text-ink-900">The local backend is not running.</p>
            <p className="mt-1 text-xs text-ink-500">
              The engine log lives in the sidecar&apos;s data directory, so there is nothing to read
              without it. Start it with <code className="font-mono">npm run sidecar</code>. {error}
            </p>
          </div>
        </div>
      ) : null}

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search message, rule, reply or number…"
          className="h-9 max-w-sm"
          aria-label="Search engine log"
        />
        <Select
          value={filter}
          onChange={(e) => setFilter(e.target.value as Filter)}
          className="h-9 w-auto"
          aria-label="Filter engine log"
        >
          <option value="all">All entries</option>
          <option value="matched">Matched only</option>
          <option value="unmatched">Unmatched only</option>
          <option value="operator">Needs a human</option>
          <option value="sent">Replies sent</option>
          <option value="failed">Failures</option>
        </Select>
        <span className="ml-auto inline-flex items-center gap-1.5 text-xs text-ink-500">
          <Filter className="h-3.5 w-3.5" />
          {rows.length} of {entries.length}
        </span>
      </div>

      {rows.length === 0 ? (
        <Empty
          title={error ? 'No log available' : 'Nothing logged yet'}
          description={
            error
              ? 'Start the local backend, then refresh.'
              : 'The engine writes here as soon as an inbound WhatsApp message is evaluated.'
          }
          icon={<ScrollText className="h-7 w-7" />}
        />
      ) : (
        <Panel bodyClassName="p-0">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-white/[0.08] text-sm">
              <thead className="bg-surface-soft">
                <tr>
                  <th className="px-4 py-2.5 text-left font-medium text-ink-500">When</th>
                  <th className="px-4 py-2.5 text-left font-medium text-ink-500">From / rule</th>
                  <th className="px-4 py-2.5 text-left font-medium text-ink-500">Inbound</th>
                  <th className="px-4 py-2.5 text-left font-medium text-ink-500">Decision</th>
                  <th className="px-4 py-2.5 text-center font-medium text-ink-500">Outcome</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.08]">
                {rows.map((entry, index) => {
                  const outcome = outcomeOf(entry);
                  return (
                    <tr key={entry.id ?? `${entry.at}-${index}`} className="align-top hover:bg-surface-soft/60">
                      <td className="whitespace-nowrap px-4 py-3 text-xs text-ink-500">
                        {formatRelative(entry.at)}
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-medium text-ink-900">
                          {entry.ruleName || (entry.ruleId ? entry.ruleId : 'No rule')}
                        </div>
                        <div className="font-mono text-[11px] text-ink-500">
                          {entry.from ? formatDisplay(entry.from) : '—'}
                        </div>
                      </td>
                      <td className="max-w-xs px-4 py-3 text-ink-700">{entry.body || '—'}</td>
                      <td className="max-w-xs px-4 py-3 text-xs text-ink-600">
                        {entry.reason ? describeEngineReason(entry.reason) : 'Evaluated.'}
                        {entry.reply ? <p className="mt-1 text-ink-800">“{entry.reply}”</p> : null}
                        {entry.error ? <p className="mt-1 text-rose-300">{entry.error}</p> : null}
                        {entry.operatorRequired ? (
                          <p className="mt-1 text-ink-500">
                            {entry.stockItemName ? `About: ${entry.stockItemName}. ` : ''}
                            <Link to="/automation/prompts" className="font-semibold text-brand-500 hover:text-brand-400">
                              Open the operator queue
                            </Link>{' '}
                            to answer it.
                          </p>
                        ) : null}
                      </td>
                      <td className="px-4 py-3 text-center">
                        <Badge variant={OUTCOME_TONE[outcome]} size="sm">
                          {outcome}
                        </Badge>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Panel>
      )}
    </PageBody>
  );
};
