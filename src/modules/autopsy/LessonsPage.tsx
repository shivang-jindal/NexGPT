import { useMemo, useState } from 'react';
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
import { LessonCard } from '@/modules/autopsy/LessonCard';
import { Lightbulb, Filter } from 'lucide-react';
import type { LessonImpact } from '@/shared/types';

const filters: { key: 'all' | LessonImpact; label: string }[] = [
  { key: 'all', label: 'All impacts' },
  { key: 'high', label: 'High impact' },
  { key: 'medium', label: 'Medium impact' },
  { key: 'low', label: 'Low impact' },
];

export function LessonsPage() {
  const lessons = useWorkOSStore((s) => s.lessons);
  const projects = useWorkOSStore((s) => s.projects);
  const promoteLessonToInsight = useWorkOSStore((s) => s.promoteLessonToInsight);

  const [filter, setFilter] = useState<'all' | LessonImpact>('all');

  const projectName = (id: string | undefined) =>
    projects.find((p) => p.id === id)?.name ?? 'Unknown project';

  const filtered = useMemo(() => {
    const list = [...lessons].sort((a, b) => {
      const rank = { high: 3, medium: 2, low: 1 } as const;
      const r = rank[b.impact] - rank[a.impact];
      if (r !== 0) return r;
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });
    if (filter === 'all') return list;
    return list.filter((l) => l.impact === filter);
  }, [lessons, filter]);

  const highCount = lessons.filter((l) => l.impact === 'high').length;
  const promoted = lessons.filter((l) => l.isInsight).length;

  return (
    <div className="mx-auto max-w-7xl px-6 py-10">
      <header className="mb-8 flex flex-wrap items-start justify-between gap-6">
        <div>
          <div className="mb-2 inline-flex items-center gap-2 rounded-full bg-brand-50 px-3 py-1 text-xs font-medium text-brand-700 ring-1 ring-brand-100">
            <Lightbulb className="h-3.5 w-3.5" />
            Lessons library
          </div>
          <h1 className="text-3xl font-semibold tracking-tight text-ink-900">
            Lessons learned across all projects
          </h1>
          <p className="mt-2 max-w-2xl text-sm text-ink-500">
            Every project autopsy surfaces concrete lessons. Promote the most
            actionable ones to Insights so future projects get warned.
          </p>
        </div>
        <div className="grid grid-cols-3 gap-3">
          <Card>
            <CardContent className="p-4 text-center">
              <div className="text-xs font-medium uppercase tracking-wider text-ink-500">
                Total
              </div>
              <div className="mt-1 text-2xl font-semibold text-ink-900">
                {lessons.length}
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-4 text-center">
              <div className="text-xs font-medium uppercase tracking-wider text-ink-500">
                High impact
              </div>
              <div className="mt-1 text-2xl font-semibold text-rose-300">
                {highCount}
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-4 text-center">
              <div className="text-xs font-medium uppercase tracking-wider text-ink-500">
                Promoted
              </div>
              <div className="mt-1 text-2xl font-semibold text-ink-500">
                {promoted}
              </div>
            </CardContent>
          </Card>
        </div>
      </header>

      <Card className="mb-6">
        <CardContent className="flex flex-wrap items-center gap-2 p-4">
          <Filter className="h-4 w-4 text-ink-500" />
          {filters.map((f) => {
            const active = filter === f.key;
            return (
              <button
                key={f.key}
                onClick={() => setFilter(f.key)}
                className={
                  'rounded-full px-3 py-1.5 text-xs font-medium transition-colors ' +
                  (active
                    ? 'bg-ink-800 text-ink-50'
                    : 'bg-night-900 text-ink-600 hover:bg-night-800')
                }
              >
                {f.label}
              </button>
            );
          })}
          <div className="ml-auto text-xs text-ink-500">
            Showing {filtered.length} of {lessons.length} lessons
          </div>
        </CardContent>
      </Card>

      {filtered.length === 0 ? (
        <EmptyState
          icon={<Lightbulb className="h-7 w-7" />}
          title="No lessons yet"
          description="Lessons are produced when you run the Autopsy on a completed project."
        />
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {filtered.map((l) => (
            <LessonCard
              key={l.id}
              lesson={l}
              projectName={projectName(l.projectId)}
              onPromote={promoteLessonToInsight}
            />
          ))}
        </div>
      )}
    </div>
  );
}
