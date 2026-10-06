import * as React from 'react';
import {
  ChevronDown,
  ChevronUp,
  FileText,
  Clock,
  ListTodo,
  ShieldAlert,
  AlertTriangle,
  ImageIcon,
} from 'lucide-react';
import {
  Card,
  Badge,
  cn,
  formatRelative,
} from '../../shared';
import type { AIStatus, Capture } from '../../shared/types';

type ExtractedSection = 'tasks' | 'requirements' | 'deadlines' | 'blockers';
type ExtractedItem =
  | Capture['tasks'][number]
  | Capture['requirements'][number]
  | Capture['deadlines'][number]
  | Capture['blockers'][number];

export type { ExtractedSection, ExtractedItem };

interface CaptureCardProps {
  capture: Capture;
  defaultOpen?: boolean;
  renderItem?: (props: { type: ExtractedSection; item: ExtractedItem }) => React.ReactNode;
}

const sectionMeta = {
  tasks: { label: 'Tasks', icon: ListTodo, accent: 'text-brand-600 bg-brand-50 border-brand-200' },
  requirements: { label: 'Requirements', icon: ShieldAlert, accent: 'text-ink-500 bg-white/[0.10] border-white/[0.12]' },
  deadlines: { label: 'Deadlines', icon: Clock, accent: 'text-ink-700 bg-white/[0.08] border-white/[0.12]' },
  blockers: { label: 'Blockers', icon: AlertTriangle, accent: 'text-rose-300 bg-rose-500/[0.12] border-rose-500/30' },
} as const;

export const CaptureCard: React.FC<CaptureCardProps> = ({
  capture,
  defaultOpen = false,
  renderItem,
}) => {
  const [open, setOpen] = React.useState(defaultOpen);
  const counts = {
    tasks: capture.tasks.length,
    requirements: capture.requirements.length,
    deadlines: capture.deadlines.length,
    blockers: capture.blockers.length,
  };

  return (
    <Card className="overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="w-full px-5 py-4 text-left transition hover:bg-surface-soft"
      >
        <div className="flex items-start gap-4">
          <div
            className={cn(
              'flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border',
              capture.source === 'image'
                ? 'text-ink-500 bg-white/[0.10] border-white/[0.12]'
                : capture.source === 'mixed'
                ? 'text-ink-500 bg-white/[0.10] border-white/[0.12]'
                : 'text-brand-700 bg-brand-50 border-brand-200',
            )}
          >
            {capture.source === 'image' ? (
              <ImageIcon className="h-5 w-5" />
            ) : capture.source === 'mixed' ? (
              <>
                <FileText className="h-5 w-5" />
                <ImageIcon className="h-4 w-4 -ml-2" />
              </>
            ) : (
              <FileText className="h-5 w-5" />
            )}
          </div>
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <Badge
                variant="outline"
                size="sm"
                className="capitalize"
              >
                {capture.source}
              </Badge>
              <span className="text-xs text-ink-500">
                {formatRelative(capture.createdAt)}
              </span>
            </div>
            <p className="mt-1.5 line-clamp-2 text-sm font-medium text-ink-800">
              {capture.summary}
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-1.5">
              {Object.entries(sectionMeta).map(([key, meta]) => {
                const k = key as keyof typeof sectionMeta;
                if (counts[k] === 0) return null;
                const Icon = meta.icon;
                return (
                  <span
                    key={k}
                    className={cn(
                      'inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 text-[11px] font-medium',
                      meta.accent,
                    )}
                  >
                    <Icon className="h-3 w-3" />
                    {counts[k]} {meta.label}
                  </span>
                );
              })}
              {counts.tasks + counts.requirements + counts.deadlines + counts.blockers === 0 && (
                <span className="text-xs text-ink-600">No items extracted</span>
              )}
            </div>
          </div>
          <div className="ml-auto shrink-0 self-start text-ink-600">
            {open ? (
              <ChevronUp className="h-5 w-5" />
            ) : (
              <ChevronDown className="h-5 w-5" />
            )}
          </div>
        </div>
      </button>

      {open && (
        <div className="border-t border-white/10 bg-surface-soft/60 px-5 py-4 space-y-4">
          {(Object.keys(sectionMeta) as ExtractedSection[]).map((key) => {
            const items = capture[key] as unknown as ExtractedItem[];
            if (!items || items.length === 0) return null;
            const meta = sectionMeta[key];
            const Icon = meta.icon;
            return (
              <section key={key}>
                <div className="mb-2 flex items-center gap-2">
                  <Icon className={cn('h-4 w-4', meta.accent.split(' ')[0])} />
                  <h5 className="text-xs font-semibold uppercase tracking-wider text-ink-500">
                    {meta.label}
                  </h5>
                  <span className="text-xs text-ink-600">· {items.length}</span>
                </div>
                <div className="space-y-2">
                  {items.map((it, idx) =>
                    renderItem ? (
                      <div key={(it as { id?: string }).id || idx}>
                        {renderItem({
                          type: key,
                          item: it,
                        })}
                      </div>
                    ) : (
                      <DefaultRow item={it} />
                    ),
                  )}
                </div>
              </section>
            );
          })}
        </div>
      )}
    </Card>
  );
};

const DefaultRow: React.FC<{ item: ExtractedItem }> = ({ item }) => {
  const record = item as unknown as Record<string, unknown>;
  const title = (record.title as string) || '';
  return (
    <div className="rounded-xl border border-white/10 bg-surface px-4 py-2.5">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm text-ink-800">{title}</span>
        {record.aiStatus ? (
          <Badge aiStatus={record.aiStatus as AIStatus} size="sm">
            {String(record.aiStatus)}
          </Badge>
        ) : null}
      </div>
    </div>
  );
};
