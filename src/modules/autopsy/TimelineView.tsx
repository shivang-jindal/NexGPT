import { cn } from '@/shared/utils/cn';
import { Badge } from '@/shared/components/ui/Badge';
import {
  CheckCircle2,
  GitBranch,
  AlertTriangle,
  Camera,
  Flag,
  Sparkles,
} from 'lucide-react';
import type { TimelineEvent, TimelineEventKind } from '@/shared/types';
import { format, formatDistanceToNow } from 'date-fns';

interface TimelineViewProps {
  events: TimelineEvent[];
  className?: string;
  maxItems?: number;
}

/**
 * Presentation metadata per timeline kind.
 *
 * `Partial` because `TimelineEventKind` also carries the legacy
 * `namespace:verb` forms; unknown kinds fall back to the default entry below.
 */
const kindMeta: Partial<
  Record<
    TimelineEventKind,
    { label: string; icon: React.ComponentType<{ className?: string }>; tone: string; badge: 'default' | 'success' | 'warning' | 'danger' | 'info' }
  >
> = {
  capture: {
    label: 'Capture',
    icon: Camera,
    tone: 'bg-brand-50 text-brand-700 ring-brand-200',
    badge: 'info',
  },
  task: {
    label: 'Task',
    icon: CheckCircle2,
    tone: 'bg-night-800 text-ink-700 ring-white/10',
    badge: 'default',
  },
  requirement: {
    label: 'Requirement',
    icon: Flag,
    tone: 'bg-white/[0.10] text-ink-500 ring-white/[0.12]',
    badge: 'info',
  },
  autopsy: {
    label: 'Autopsy',
    icon: Sparkles,
    tone: 'bg-white/[0.10] text-ink-500 ring-white/[0.12]',
    badge: 'info',
  },
  'project:start': {
    label: 'Project start',
    icon: Flag,
    tone: 'bg-brand-50 text-brand-700 ring-brand-200',
    badge: 'info',
  },
  'task:done': {
    label: 'Task done',
    icon: CheckCircle2,
    tone: 'bg-white/[0.10] text-ink-500 ring-white/[0.12]',
    badge: 'success',
  },
  'blocker:found': {
    label: 'Blocker',
    icon: AlertTriangle,
    tone: 'bg-rose-500/[0.12] text-rose-300 ring-rose-500/30',
    badge: 'danger',
  },
  'autopsy:run': {
    label: 'Autopsy',
    icon: Sparkles,
    tone: 'bg-white/[0.10] text-ink-500 ring-white/[0.12]',
    badge: 'info',
  },
  taskdone: {
    label: 'Task done',
    icon: CheckCircle2,
    tone: 'bg-accent-mint/[0.15] text-ink-500 ring-accent-mint/30',
    badge: 'success',
  },
  decision: {
    label: 'Decision',
    icon: GitBranch,
    tone: 'bg-brand-50 text-brand-700 ring-brand-200',
    badge: 'info',
  },
  blocker: {
    label: 'Blocker',
    icon: AlertTriangle,
    tone: 'bg-accent-rose/[0.15] text-rose-300 ring-accent-rose/30',
    badge: 'danger',
  },
  snapshot: {
    label: 'Snapshot',
    icon: Camera,
    tone: 'bg-accent-violet/[0.15] text-ink-500 ring-accent-violet/30',
    badge: 'default',
  },
  deadline: {
    label: 'Milestone',
    icon: Flag,
    tone: 'bg-accent-amber/[0.15] text-ink-700 ring-accent-amber/30',
    badge: 'warning',
  },
};

const FALLBACK_META = {
  label: 'Event',
  icon: Flag,
  tone: 'bg-night-800 text-ink-600 ring-white/10',
  badge: 'default',
} as const;

export function TimelineView({ events, className, maxItems }: TimelineViewProps) {
  const visible = maxItems ? events.slice(0, maxItems) : events;
  if (visible.length === 0) {
    return (
      <div className="py-10 text-center text-sm text-ink-500">
        No timeline events yet.
      </div>
    );
  }
  return (
    <ol className={cn('relative w-full', className)}>
      <span
        aria-hidden
        className="absolute left-1/2 top-0 h-full w-px -translate-x-1/2 bg-night-800 md:left-6"
      />
      <ul className="flex flex-col gap-8">
        {visible.map((event, idx) => {
          const meta = kindMeta[event.kind] ?? FALLBACK_META;
          const Icon = meta.icon;
          const isLeft = idx % 2 === 0;
          const ts = new Date(event.occurredAt ?? event.timestamp ?? event.at ?? Date.now());
          return (
            <li
              key={event.id}
              className="relative grid grid-cols-[auto_1fr] items-start gap-4 md:grid-cols-[3rem_1fr]"
            >
              <div className="relative z-10 flex md:justify-start md:pl-0">
                <div
                  className={cn(
                    'flex h-12 w-12 items-center justify-center rounded-full ring-1 shadow-card',
                    meta.tone,
                  )}
                >
                  <Icon className="h-5 w-5" />
                </div>
              </div>
              <div
                className={cn(
                  'animate-fade-in rounded-xl2 border border-white/10 bg-surface p-5 shadow-soft',
                  'md:ml-0',
                  isLeft ? '' : '',
                )}
              >
                <div className="flex flex-wrap items-center gap-2">
                  <h4 className="text-sm font-semibold text-ink-900">
                    {event.title}
                  </h4>
                  <Badge variant={meta.badge}>{meta.label}</Badge>
                </div>
                {event.description ? (
                  <p className="mt-2 text-sm leading-relaxed text-ink-600">
                    {event.description}
                  </p>
                ) : null}
                <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-ink-500">
                  <span>{format(ts, 'MMM d, yyyy · HH:mm')}</span>
                  <span aria-hidden>·</span>
                  <span>{formatDistanceToNow(ts, { addSuffix: true })}</span>
                  {event.actor ? (
                    <>
                      <span aria-hidden>·</span>
                      <span className="inline-flex items-center gap-1">
                        <span className="inline-flex h-4 w-4 items-center justify-center rounded-full bg-night-800 text-[10px] font-semibold text-ink-600">
                          {event.actor.slice(0, 1)}
                        </span>
                        {event.actor}
                      </span>
                    </>
                  ) : null}
                </div>
              </div>
            </li>
          );
        })}
      </ul>
    </ol>
  );
}
