/**
 * Daily operations digest, shown on the dashboard and exportable.
 *
 * Everything on screen comes from `buildDailyDigest` over the live stores -
 * there is no separate digest record to drift out of date. The export exists
 * because the point of a digest is to leave the app: it can be copied, saved
 * as Markdown, or written to the sidecar's disk store so it survives a cache
 * clear and can be opened by anything.
 */
import * as React from 'react';
import { Link } from 'react-router-dom';
import {
  ClipboardList,
  Copy,
  Download,
  HardDriveDownload,
  MessageSquareReply,
  ShoppingCart,
  TrendingDown,
  Boxes,
  AlertTriangle,
  MessagesSquare,
} from 'lucide-react';
import { Badge, Button } from '@/shared/components/ui';
import { useWorkOSWholesalerStore } from '@/store/workosStore';
import { checkBackend, writeStorage } from '@/modules/whatsapp/backend';
import { downloadText } from '@/shared/utils/download';
import {
  buildDailyDigest,
  digestToMarkdown,
  type DigestSection,
  type DigestTone,
} from './digest';

const SECTION_ICON: Record<DigestSection['id'], React.ReactNode> = {
  stock: <Boxes className="h-4 w-4" />,
  forecast: <TrendingDown className="h-4 w-4" />,
  restock: <ShoppingCart className="h-4 w-4" />,
  followups: <MessageSquareReply className="h-4 w-4" />,
  messages: <MessagesSquare className="h-4 w-4" />,
  prompts: <AlertTriangle className="h-4 w-4" />,
};

const TONE_VARIANT: Record<DigestTone, 'muted' | 'info' | 'warning' | 'danger' | 'success'> = {
  neutral: 'muted',
  warning: 'warning',
  danger: 'danger',
  success: 'success',
};

const SECTION_LINK: Partial<Record<DigestSection['id'], string>> = {
  stock: '/inventory',
  forecast: '/inventory/restock',
  restock: '/inventory/restock',
  followups: '/whatsapp/followups',
  messages: '/whatsapp/messages',
  prompts: '/automation/prompts',
};

export const DailyDigestPanel: React.FC = () => {
  const stockItems = useWorkOSWholesalerStore((s) => s.stockItems);
  const stockChangeLogs = useWorkOSWholesalerStore((s) => s.stockChangeLogs);
  const restockEntries = useWorkOSWholesalerStore((s) => s.restockEntries);
  const messages = useWorkOSWholesalerStore((s) => s.whatsappMessageLogs);
  const prompts = useWorkOSWholesalerStore((s) => s.outOfStockPrompts);
  const campaigns = useWorkOSWholesalerStore((s) => s.whatsappCampaigns);
  const contacts = useWorkOSWholesalerStore((s) => s.audienceContacts);
  const templates = useWorkOSWholesalerStore((s) => s.messageTemplates);
  const pushToast = useWorkOSWholesalerStore((s) => s.pushToast);

  const [saving, setSaving] = React.useState(false);
  // null while probing. The save button is a real action only when the local
  // backend is actually there; otherwise it is disabled and says why, instead
  // of failing after the click.
  const [backendAvailable, setBackendAvailable] = React.useState<boolean | null>(null);

  React.useEffect(() => {
    let cancelled = false;
    void checkBackend().then((status) => {
      if (!cancelled) setBackendAvailable(status.available);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const digest = React.useMemo(
    () =>
      buildDailyDigest({
        stockItems,
        stockChangeLogs,
        restockEntries,
        messages,
        prompts,
        campaigns,
        contacts,
        templates,
      }),
    [stockItems, stockChangeLogs, restockEntries, messages, prompts, campaigns, contacts, templates],
  );
  const markdown = React.useMemo(() => digestToMarkdown(digest), [digest]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(markdown);
      pushToast({ kind: 'success', title: 'Digest copied', body: 'Paste it into WhatsApp or email.' });
    } catch {
      pushToast({
        kind: 'error',
        title: 'Could not copy',
        body: 'The clipboard is unavailable here. Download the Markdown instead.',
      });
    }
  };

  const saveToDisk = async () => {
    setSaving(true);
    try {
      await writeStorage(`daily-digest-${digest.date}`, { markdown, digest });
      pushToast({
        kind: 'success',
        title: 'Digest saved to disk',
        body: `daily-digest-${digest.date}.json`,
      });
    } catch (err) {
      pushToast({
        kind: 'error',
        title: 'Backend not reachable',
        body:
          err instanceof Error
            ? `${err.message} Start it with \`npm run sidecar\`.`
            : 'Start the backend with `npm run sidecar` and retry.',
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="mb-8" aria-label="Daily operations digest">
      <div className="card overflow-hidden">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-white/10 px-5 py-4">
          <div className="min-w-0">
            <h2 className="flex items-center gap-2 section-title">
              <ClipboardList className="h-4 w-4" /> Daily digest
              <span className="font-mono text-xs font-normal text-ink-500">{digest.date}</span>
            </h2>
            <p className="mt-1 text-sm text-ink-900">{digest.headline}</p>
            <p className="mt-0.5 text-xs text-ink-500">
              Built from this account&apos;s records. Estimates are labelled; nothing is invented.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" variant="secondary" leftIcon={<Copy className="h-3.5 w-3.5" />} onClick={() => void copy()}>
              Copy
            </Button>
            <Button
              size="sm"
              variant="secondary"
              leftIcon={<Download className="h-3.5 w-3.5" />}
              onClick={() => downloadText(`daily-digest-${digest.date}.md`, markdown)}
            >
              Download .md
            </Button>
            <Button
              size="sm"
              variant="ghost"
              leftIcon={<HardDriveDownload className="h-3.5 w-3.5" />}
              onClick={() => void saveToDisk()}
              disabled={saving || backendAvailable !== true}
              title={
                backendAvailable === null
                  ? 'Checking the local backend…'
                  : backendAvailable
                    ? 'Write this digest to the backend disk store'
                    : 'Needs the local backend. Start it with `npm run sidecar`.'
              }
            >
              {saving ? 'Saving…' : backendAvailable === false ? 'Save to disk (backend off)' : 'Save to disk'}
            </Button>
          </div>
        </div>

        <div className="grid gap-px bg-white/[0.08] sm:grid-cols-2 lg:grid-cols-3">
          {digest.sections.map((section) => (
            <div key={section.id} className="bg-surface-solid p-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="flex min-w-0 items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-ink-600">
                  <span className="text-ink-500">{SECTION_ICON[section.id]}</span>
                  <span className="truncate">{section.title}</span>
                </h3>
                <Badge variant={section.count ? 'warning' : 'success'} size="sm">
                  {section.count}
                </Badge>
              </div>

              {section.lines.length === 0 ? (
                <p className="mt-2 text-xs text-ink-500">{section.empty}</p>
              ) : (
                <ul className="mt-2 space-y-1.5">
                  {section.lines.slice(0, 3).map((line, i) => (
                    <li key={`${section.id}-${i}`} className="text-xs leading-snug">
                      <span className="text-ink-800">{line.label}</span>
                      {line.detail ? <span className="block text-ink-500">{line.detail}</span> : null}
                    </li>
                  ))}
                  {section.count > 3 ? (
                    <li className="text-xs text-ink-500">…and {section.count - 3} more</li>
                  ) : null}
                </ul>
              )}

              {SECTION_LINK[section.id] ? (
                <Link
                  to={SECTION_LINK[section.id]!}
                  className="mt-2 inline-block text-[11px] font-semibold text-brand-500 hover:text-brand-400"
                >
                  Open
                </Link>
              ) : null}
            </div>
          ))}
        </div>
      </div>
    </section>
  );
};
