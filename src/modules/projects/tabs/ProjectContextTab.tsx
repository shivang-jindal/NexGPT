import { useParams } from 'react-router-dom';
import { useWorkOSStore } from '@/shared/store/useWorkOSStore';
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
  Badge,
  EmptyState,
} from '@/shared/components/ui';
import { BookOpen, Camera, Database, ChevronRight } from 'lucide-react';
import { format } from 'date-fns';
import type { ContextSnapshot } from '@/shared/types';
import { cn } from '@/shared/utils/cn';

export function ProjectContextTab() {
  const { project: projectId = '' } = useParams();
  const snapshots = useWorkOSStore((s) =>
    s.contextSnapshots.filter((c) => c.projectId === projectId),
  );
  const captures = useWorkOSStore((s) =>
    s.captures.filter((c) => c.projectId === projectId),
  ).length;

  return (
    <div className="animate-fade-in space-y-6">
      <section className="grid gap-4 md:grid-cols-3">
        <Card>
          <CardContent className="p-5">
            <div className="flex items-center justify-between">
              <div>
                <div className="text-xs font-medium uppercase tracking-wider text-ink-500">
                  Snapshots
                </div>
                <div className="mt-1 text-2xl font-semibold text-ink-900">
                  {snapshots.length}
                </div>
              </div>
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/[0.10] text-ink-500">
                <Camera className="h-5 w-5" />
              </div>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-5">
            <div className="flex items-center justify-between">
              <div>
                <div className="text-xs font-medium uppercase tracking-wider text-ink-500">
                  Context sources
                </div>
                <div className="mt-1 text-2xl font-semibold text-ink-900">
                  {snapshots.reduce((a, b) => a + (b.sourceCount ?? 0), 0) + captures}
                </div>
              </div>
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-50 text-brand-700">
                <Database className="h-5 w-5" />
              </div>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-5">
            <div className="flex items-center justify-between">
              <div>
                <div className="text-xs font-medium uppercase tracking-wider text-ink-500">
                  Context engine
                </div>
                <div className="mt-1 text-2xl font-semibold text-ink-500">
                  Contextos
                </div>
                <div className="mt-0.5 text-xs text-ink-500">Live indexing</div>
              </div>
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/[0.10]">
                <BookOpen className="h-5 w-5 text-ink-500" />
              </div>
            </div>
          </CardContent>
        </Card>
      </section>

      <section>
        <Card>
          <CardHeader className="flex-row flex-wrap items-center justify-between gap-4 space-y-0">
            <div>
              <CardTitle>Context snapshots</CardTitle>
              <CardDescription>
                Captured by Contextos at key milestones — searchable summaries of the project state.
              </CardDescription>
            </div>
            <Badge variant="info">Auto-generated</Badge>
          </CardHeader>
          <CardContent className="pt-0">
            {snapshots.length === 0 ? (
              <EmptyState
                icon={<Camera className="h-6 w-6" />}
                title="No snapshots yet"
                description="Contextos captures a snapshot automatically on kickoff, mid-sprint, and milestone changes."
              />
            ) : (
              <ol className="relative border-l border-white/10 pl-8">
                {snapshots
                  .slice()
                  .sort(
                    (a, b) =>
                      new Date(a.capturedAt).getTime() - new Date(b.capturedAt).getTime(),
                  )
                  .map((s, idx) => (
                    <SnapshotRow key={s.id} snapshot={s} index={idx} isLast={idx === snapshots.length - 1} />
                  ))}
              </ol>
            )}
          </CardContent>
        </Card>
      </section>
    </div>
  );
}

function SnapshotRow({
  snapshot,
  index,
  isLast,
}: {
  snapshot: ContextSnapshot;
  index: number;
  isLast: boolean;
}) {
  return (
    <li className={cn('relative pb-8', isLast && 'pb-0')}>
      <span
        className={cn(
          'absolute -left-[37px] top-1 flex h-8 w-8 items-center justify-center rounded-full ring-4 ring-white shadow-card',
          index === 0
            ? 'bg-brand-600 text-ink-50'
            : 'bg-accent-violet text-ink-50',
        )}
      >
        <Camera className="h-4 w-4" />
      </span>
      <Card className="transition-shadow hover:shadow-card">
        <CardContent className="p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h4 className="font-semibold text-ink-900">{snapshot.title}</h4>
                <Badge variant="default">Snapshot #{index + 1}</Badge>
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-ink-500">
                <span>{format(new Date(snapshot.capturedAt), 'MMM d, yyyy · HH:mm')}</span>
                {snapshot.sourceCount ? (
                  <>
                    <span aria-hidden>·</span>
                    <span>{snapshot.sourceCount} sources indexed</span>
                  </>
                ) : null}
              </div>
            </div>
            <button className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium text-ink-500 hover:bg-night-900 hover:text-ink-800">
              Open
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
          <p className="mt-4 rounded-xl bg-surface-soft p-4 text-sm leading-relaxed text-ink-700 ring-1 ring-inset ring-white/10">
            {snapshot.summary}
          </p>
        </CardContent>
      </Card>
    </li>
  );
}
