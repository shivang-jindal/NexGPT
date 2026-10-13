/**
 * Timeline tab.
 *
 * ## Why this file exists
 *
 * Like "Blockers", this tab was listed in `ProjectLayout`'s nav with no registered route.
 * Clicking it fell through to the project index and the page silently reverted to
 * Overview, so the advertised tab did nothing.
 *
 * Unlike Blockers, this one has no form. `TimelineView` already exists and already
 * renders `TimelineEvent`s with per-kind icons and tones, so this tab is a thin wrapper:
 * scope the store's events to the project, and let TimelineView do the work. Events are
 * written by the store as a side effect of real mutations (`pushTimeline` is called by
 * every change that alters reality), which is why there is nothing to add by hand here —
 * creating a "timeline entry" manually would duplicate what the app already records.
 */
import { useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
import { useWorkOSStore } from '@/shared/store/useWorkOSStore';
import { TimelineView } from '@/modules/autopsy/TimelineView';
import { Button, Card, EmptyState } from '@/shared/components/ui';
import { Clock } from 'lucide-react';

type KindFilter = 'all' | 'blocker' | 'decision' | 'task' | 'capture' | 'requirement' | 'autopsy';

/**
 * Groups the long `TimelineEventKind` union into the few things a person actually
 * looks for.
 *
 * Both spellings of each idea are listed — `'blocker'` and `'blocker:found'`, `'task'`
 * and `'task:done'` — because the kind union carries both the current and the legacy
 * `namespace:verb` forms, and filtering on only one of them would silently hide events.
 */
const FILTER_KINDS: Record<Exclude<KindFilter, 'all'>, readonly string[]> = {
  blocker: ['blocker', 'blocker:found'],
  decision: ['decision'],
  task: ['task', 'taskdone', 'task:done'],
  capture: ['capture'],
  requirement: ['requirement'],
  autopsy: ['autopsy', 'autopsy:run'],
};

const FILTERS: readonly KindFilter[] = [
  'all',
  'blocker',
  'decision',
  'task',
  'capture',
  'requirement',
  'autopsy',
];

export function ProjectTimelineTab() {
  const { project: projectId = '' } = useParams();
  const allEvents = useWorkOSStore((s) => s.timelineEvents);
  const [filter, setFilter] = useState<KindFilter>('all');

  const projectEvents = useMemo(
    () =>
      allEvents
        .filter((e) => e.projectId === projectId)
        .sort((a, b) => (b.occurredAt ?? '').localeCompare(a.occurredAt ?? '')),
    [allEvents, projectId],
  );

  const events = useMemo(() => {
    if (filter === 'all') return projectEvents;
    const kinds = FILTER_KINDS[filter];
    return projectEvents.filter((e) => kinds.includes(e.kind as string));
  }, [projectEvents, filter]);

  return (
    <div className="space-y-6">
      <Card>
        <div className="flex flex-wrap items-center gap-2 p-4">
          <span className="mr-1 text-xs text-ink-500">Filter</span>
          {FILTERS.map((f) => (
            <Button
              key={f}
              size="sm"
              variant={filter === f ? 'secondary' : 'ghost'}
              onClick={() => setFilter(f)}
              aria-pressed={filter === f}
            >
              {f}
            </Button>
          ))}
        </div>
      </Card>

      {projectEvents.length === 0 ? (
        <EmptyState
          icon={<Clock className="w-6 h-6" />}
          title="No activity recorded yet"
          description="Every task change, decision, blocker and capture is recorded here automatically as you work."
        />
      ) : events.length === 0 ? (
        <EmptyState
          icon={<Clock className="w-6 h-6" />}
          title={`No ${filter} events`}
          description="Nothing of this kind has happened in this project yet."
          action={{ label: 'Show all activity', onClick: () => setFilter('all') }}
        />
      ) : (
        <Card>
          <div className="p-4">
            <TimelineView events={events} />
          </div>
        </Card>
      )}
    </div>
  );
}