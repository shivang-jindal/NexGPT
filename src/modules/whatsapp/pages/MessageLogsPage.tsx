import * as React from 'react';
import { MessagesSquare, Download, ArrowDownLeft, ArrowUpRight } from 'lucide-react';
import { useWorkOSWholesalerStore } from '@/store/workosStore';
import { Badge, Button, Input, Empty, Select } from '@/shared/components/ui';
import { PageBody, PageHeader, Panel } from '@/shared/components/layout/Page';
import { formatRelative } from '@/shared/utils/date';
import { toCsv } from '@/shared/utils/export';
import { cn } from '@/shared/utils/cn';

const STATUS_VARIANT: Record<string, 'muted' | 'info' | 'success' | 'danger'> = {
  received: 'info',
  sent: 'muted',
  delivered: 'success',
  read: 'success',
  failed: 'danger',
};

/** Full inbound/outbound message history with CSV export. */
export const MessageLogsPage: React.FC = () => {
  const { whatsappMessageLogs } = useWorkOSWholesalerStore();
  const [search, setSearch] = React.useState('');
  const [direction, setDirection] = React.useState<'all' | 'inbound' | 'outbound'>('all');

  const q = search.trim().toLowerCase();
  const rows = whatsappMessageLogs.filter(
    (l) =>
      (direction === 'all' || l.direction === direction) &&
      (!q ||
        l.body.toLowerCase().includes(q) ||
        (l.name ?? '').toLowerCase().includes(q) ||
        l.phone.includes(q)),
  );

  const exportCsv = () => {
    const csv = toCsv(
      rows.map((l) => ({
        createdAt: l.createdAt,
        direction: l.direction,
        name: l.name ?? '',
        phone: l.phone,
        status: l.status,
        body: l.body,
        error: l.error ?? '',
      })),
      ['createdAt', 'direction', 'name', 'phone', 'status', 'body', 'error'],
    );
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `workos-messages-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <PageBody>
      <PageHeader
        eyebrow="WhatsApp"
        eyebrowIcon={<MessagesSquare className="h-3.5 w-3.5" />}
        title="Message Logs"
        description="Every inbound and outbound message, including dry-run entries. Export to CSV for your records."
        actions={
          <Button
            variant="secondary"
            leftIcon={<Download className="h-4 w-4" />}
            onClick={exportCsv}
            disabled={rows.length === 0}
          >
            Export CSV
          </Button>
        }
      />

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search body, name, or number…"
          className="h-9 max-w-sm"
        />
        <Select
          value={direction}
          onChange={(e) => setDirection(e.target.value as typeof direction)}
          className="h-9 w-auto"
        >
          <option value="all">All directions</option>
          <option value="inbound">Inbound</option>
          <option value="outbound">Outbound</option>
        </Select>
        <span className="ml-auto text-xs text-ink-500">
          {rows.length} of {whatsappMessageLogs.length} messages
        </span>
      </div>

      {rows.length === 0 ? (
        <Empty
          title="No messages"
          description="Run a campaign or reply from the connect page to populate this history."
          icon={<MessagesSquare className="h-7 w-7" />}
        />
      ) : (
        <Panel bodyClassName="p-0">
          <ul className="divide-y divide-white/[0.08]">
            {rows.map((l) => (
              <li key={l.id} className="px-5 py-4">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={cn(
                      'flex h-6 w-6 items-center justify-center rounded-full',
                      l.direction === 'inbound'
                        ? 'bg-white/[0.06] text-ink-500'
                        : 'bg-white/[0.14] text-ink-800',
                    )}
                    title={l.direction}
                  >
                    {l.direction === 'inbound' ? (
                      <ArrowDownLeft className="h-3.5 w-3.5" />
                    ) : (
                      <ArrowUpRight className="h-3.5 w-3.5" />
                    )}
                  </span>
                  <span className="font-medium text-ink-900">{l.name ?? l.phone}</span>
                  <span className="font-mono text-xs text-ink-500">{l.phone}</span>
                  <Badge variant={STATUS_VARIANT[l.status] ?? 'muted'} size="sm">
                    {l.status}
                  </Badge>
                  {l.campaignId ? (
                    <Badge variant="muted" size="sm">
                      campaign
                    </Badge>
                  ) : null}
                  <span className="ml-auto text-xs text-ink-600">{formatRelative(l.createdAt)}</span>
                </div>
                <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-ink-700">
                  {l.body}
                </p>
                {l.error ? <p className="mt-1 text-xs text-rose-300">{l.error}</p> : null}
              </li>
            ))}
          </ul>
        </Panel>
      )}
    </PageBody>
  );
};
