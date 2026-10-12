import { useMemo, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useWorkOSStore } from '@/shared/store/useWorkOSStore';
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
  StatCard,
  Button,
  Skeleton,
  SkeletonCard,
  Badge,
} from '@/shared/components/ui';
import { TimelineView } from './TimelineView';
import { LessonCard } from './LessonCard';
import { cn } from '@/shared/utils/cn';
import {
  CalendarDays,
  Clock,
  CheckCircle2,
  AlertTriangle,
  Lightbulb,
  Brain,
  PlayCircle,
  ArrowLeft,
  TrendingUp,
} from 'lucide-react';
import { format, differenceInDays } from 'date-fns';
import {
  PieChart,
  Pie,
  Cell,
  ResponsiveContainer,
  Tooltip,
} from 'recharts';
import type { AutopsyResult } from '@/shared/types';

export function AutopsyPage() {
  // The route is declared `/projects/:project/autopsy` (App.tsx), so the param is
// `project`. This read `:id`, which is always undefined here, so getProject('')
// returned undefined and the page was permanently stuck on "Project not found".
// Every sibling tab reads `:project`; this one was the odd one out.
const { project: id = '' } = useParams();
  const navigate = useNavigate();
  const project = useWorkOSStore((s) => s.getProject(id));
  const autopsies = useWorkOSStore((s) => s.getAutopsiesForProject(id));
  const runStoreAutopsy = useWorkOSStore((s) => s.runAutopsy);
  const promoteLessonToInsight = useWorkOSStore((s) => s.promoteLessonToInsight);

  const existing = autopsies[autopsies.length - 1];
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<AutopsyResult | null>(existing ?? null);

  const canRun = !!project && project.status === 'done';

  /** Runs the post-mortem through the store, which persists the deltas. */
  async function runAutopsy() {
    if (!project || !canRun) return;
    setLoading(true);
    try {
      const record = await runStoreAutopsy(project.id);
      if (record) setResult(record);
    } finally {
      setLoading(false);
    }
  }

  const donut = useMemo(() => {
    if (!project) return [];
    const done = project.doneTasks ?? 0;
    const remainder = Math.max(0, (project.totalTasks ?? 0) - done);
    const data: Array<{ name: string; value: number; color: string }> = [];
    if (done > 0) data.push({ name: 'Done', value: done, color: '#d6dae0' });
    if (remainder > 0) data.push({ name: 'Remaining', value: remainder, color: '#4a4a52' });
    return data;
  }, [project]);

  if (!project) {
    return (
      <div className="mx-auto max-w-6xl p-6">
        <div className="rounded-xl2 border border-white/10 bg-surface p-10 text-center">
          <p className="text-ink-500">Project not found.</p>
        </div>
      </div>
    );
  }

  if (project.status !== 'done') {
    return (
      <div className="mx-auto max-w-6xl p-6">
        <Button
          variant="ghost"
          size="sm"
          leftIcon={<ArrowLeft className="h-4 w-4" />}
          onClick={() => navigate(`/projects/${project.id}`)}
          className="mb-6"
        >
          Back to project
        </Button>
        <Card>
          <CardContent className="flex flex-col items-center gap-3 p-12 text-center">
            <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-night-800 text-ink-500">
              <Brain className="h-7 w-7" />
            </div>
            <h3 className="text-xl font-semibold text-ink-900">
              Autopsy is available once the project is marked done.
            </h3>
            <p className="max-w-md text-sm text-ink-500">
              Complete all tasks and change the project status to run the
              post-mortem analysis.
            </p>
            <Badge variant="warning" className="mt-2">
              Project status: {project.status}
            </Badge>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-7xl px-6 py-8">
      <header className="mb-8 flex flex-wrap items-start justify-between gap-4">
        <div>
          <Button
            variant="ghost"
            size="sm"
            leftIcon={<ArrowLeft className="h-4 w-4" />}
            onClick={() => navigate(`/projects/${project.id}`)}
            className="mb-2"
          >
            Back to project
          </Button>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-2xl font-semibold text-ink-900">
              {project.name} â€” Autopsy
            </h1>
            <Badge variant="success">Project done</Badge>
            {result ? (
              <Badge variant="muted">
                Ran {format(new Date(result.ranAt), 'MMM d, HH:mm')}
              </Badge>
            ) : null}
          </div>
          {project.description ? (
            <p className="mt-2 max-w-2xl text-sm text-ink-500">
              {project.description}
            </p>
          ) : null}
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="primary"
            size="md"
            leftIcon={<PlayCircle className="h-4 w-4" />}
            loading={loading}
            disabled={!canRun || loading}
            onClick={runAutopsy}
          >
            {result ? 'Re-run Autopsy' : 'Run Autopsy'}
          </Button>
        </div>
      </header>

      {!result && !loading ? (
        <Card>
          <CardContent className="p-12 text-center">
            <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-brand-50 text-brand-600">
              <Brain className="h-8 w-8" />
            </div>
            <h3 className="text-lg font-semibold text-ink-900">
              Run the project autopsy
            </h3>
            <p className="mx-auto mt-2 max-w-lg text-sm text-ink-500">
              AI will reconstruct the project timeline, surface blocker
              patterns, and turn lessons learned into actionable insights for
              future projects.
            </p>
            <div className="mt-6 flex justify-center">
              <Button
                variant="primary"
                loading={loading}
                leftIcon={<PlayCircle className="h-4 w-4" />}
                onClick={runAutopsy}
              >
                {loading ? 'Analyzingâ€¦' : 'Run Autopsy'}
              </Button>
            </div>
          </CardContent>
        </Card>
      ) : null}

      {loading && !result ? (
        <div className="grid gap-6 md:grid-cols-2 xl:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <SkeletonCard key={i} />
          ))}
        </div>
      ) : null}

      {result ? (
        <div className="animate-slide-up space-y-10">
          <section aria-labelledby="summary-heading">
            <div className="mb-4 flex items-center gap-2">
              <TrendingUp className="h-5 w-5 text-ink-500" />
              <h2
                id="summary-heading"
                className="text-sm font-semibold uppercase tracking-wider text-ink-500"
              >
                Summary
              </h2>
            </div>
            <div className="grid gap-4 lg:grid-cols-4">
              <StatCard
                label="Total days"
                value={`${result.summary.totalDays}d`}
                hint={`${project.startedAt ? format(new Date(project.startedAt), 'MMM d') : 'â€”'} â†’ ${project.endedAt ? format(new Date(project.endedAt), 'MMM d, yyyy') : 'â€”'}`}
                icon={<CalendarDays className="h-5 w-5" />}
              />
              <StatCard
                label="Task done rate"
                value={`${result.summary.taskDoneRate}%`}
                hint={`${project.doneTasks} / ${project.totalTasks} tasks complete`}
                icon={<CheckCircle2 className="h-5 w-5" />}
                className="lg:col-span-1"
              />
              <div className="rounded-xl2 border border-white/10 bg-surface p-5 shadow-soft">
                <div className="flex flex-col gap-1">
                  <span className="text-xs font-medium uppercase tracking-wider text-ink-500">
                    Done vs remaining
                  </span>
                  <div className="mt-2 h-32 w-full">
                    <ResponsiveContainer>
                      <PieChart>
                        <Tooltip />
                        <Pie
                          data={donut}
                          dataKey="value"
                          nameKey="name"
                          innerRadius={36}
                          outerRadius={52}
                          paddingAngle={3}
                        >
                          {donut.map((entry, i) => (
                            <Cell key={i} fill={entry.color} />
                          ))}
                        </Pie>
                      </PieChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              </div>
              <StatCard
                label="Avg blocker resolve"
                value={
                  Number.isFinite(result.summary.avgBlockerResolveHours)
                    ? `${Math.round(result.summary.avgBlockerResolveHours * 10) / 10}h`
                    : 'â€”'
                }
                hint={
                  project.startedAt && project.endedAt
                    ? `${differenceInDays(new Date(project.endedAt), new Date(project.startedAt))} day span`
                    : undefined
                }
                icon={<Clock className="h-5 w-5" />}
              />
            </div>
          </section>

          <section aria-labelledby="timeline-heading">
            <div className="mb-4 flex items-center gap-2">
              <Clock className="h-5 w-5 text-ink-500" />
              <h2
                id="timeline-heading"
                className="text-sm font-semibold uppercase tracking-wider text-ink-500"
              >
                Timeline reconstruction
              </h2>
            </div>
            <Card>
              <CardContent className="p-6 md:p-8">
                <TimelineView events={result.timeline} />
              </CardContent>
            </Card>
          </section>

          <section aria-labelledby="blockers-heading">
            <div className="mb-4 flex items-center gap-2">
              <AlertTriangle className="h-5 w-5 text-ink-500" />
              <h2
                id="blockers-heading"
                className="text-sm font-semibold uppercase tracking-wider text-ink-500"
              >
                Blockers analysis
              </h2>
            </div>
            <div className="grid gap-4 lg:grid-cols-3">
              <StatCard
                label="Blockers raised"
                value={result.blockers.total}
                icon={<AlertTriangle className="h-5 w-5" />}
              />
              <StatCard
                label="Resolved"
                value={result.blockers.resolved}
                hint={
                  result.blockers.total > 0
                    ? `${Math.round((result.blockers.resolved / result.blockers.total) * 100)}% resolve rate`
                    : undefined
                }
                icon={<CheckCircle2 className="h-5 w-5" />}
              />
              <Card>
                <CardHeader>
                  <CardTitle className="text-base">Top patterns</CardTitle>
                  <CardDescription>
                    Root-cause categories surfaced from the timeline.
                  </CardDescription>
                </CardHeader>
                <CardContent className="pt-2">
                  {result.blockers.patterns.length === 0 ? (
                    <p className="text-sm text-ink-500">
                      No blocker patterns detected.
                    </p>
                  ) : (
                    <ul className="space-y-3">
                      {result.blockers.patterns.map((p, idx) => {
                        const maxPct = Math.max(
                          1,
                          ...result.blockers.patterns.map((x) => x.count),
                        );
                        const pct = Math.round((p.count / maxPct) * 100);
                        return (
                          <li key={p.label}>
                            <div className="mb-1 flex items-center justify-between text-sm">
                              <span className="font-medium text-ink-800">
                                <span
                                  className={cn(
                                    'mr-2 inline-flex h-5 w-5 items-center justify-center rounded-full text-[10px] font-semibold text-white',
                                    idx === 0
                                      ? 'bg-accent-rose'
                                      : idx === 1
                                      ? 'bg-accent-amber'
                                      : 'bg-accent-sky',
                                  )}
                                >
                                  {idx + 1}
                                </span>
                                {p.label}
                              </span>
                              <span className="text-xs text-ink-500">
                                {p.count}
                              </span>
                            </div>
                            <div className="h-2 w-full overflow-hidden rounded-full bg-night-800">
                              <div
                                className={cn(
                                  'h-full rounded-full',
                                  idx === 0
                                    ? 'bg-accent-rose'
                                    : idx === 1
                                    ? 'bg-accent-amber'
                                    : 'bg-accent-sky',
                                )}
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </CardContent>
              </Card>
            </div>
          </section>

          <section aria-labelledby="lessons-heading">
            <div className="mb-4 flex items-center gap-2">
              <Lightbulb className="h-5 w-5 text-ink-500" />
              <h2
                id="lessons-heading"
                className="text-sm font-semibold uppercase tracking-wider text-ink-500"
              >
                Lessons learned
              </h2>
            </div>
            {result.lessons.length === 0 ? (
              <Card>
                <CardContent className="p-10 text-center text-sm text-ink-500">
                  No lessons surfaced yet. Re-run the autopsy if the project
                  data changed.
                </CardContent>
              </Card>
            ) : (
              <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                {result.lessons.map((l) => (
                  <LessonCard
                    key={l.id}
                    lesson={l}
                    onPromote={promoteLessonToInsight}
                  />
                ))}
              </div>
            )}
          </section>

          <section aria-labelledby="insights-heading">
            <div className="mb-4 flex items-center gap-2">
              <Brain className="h-5 w-5 text-ink-500" />
              <h2
                id="insights-heading"
                className="text-sm font-semibold uppercase tracking-wider text-ink-500"
              >
                Insights &amp; warnings for next projects
              </h2>
            </div>
            {result.insights.length === 0 ? (
              <Card>
                <CardContent className="p-10 text-center text-sm text-ink-500">
                  No cross-project insights generated yet.
                </CardContent>
              </Card>
            ) : (
              <div className="grid gap-4 md:grid-cols-2">
                {result.insights.map((ins) => (
                  <InsightCard key={ins.id} insight={ins} />
                ))}
              </div>
            )}
          </section>
        </div>
      ) : null}
    </div>
  );
}

export function InsightCard({
  insight,
  projectName,
  className,
}: {
  insight: {
    id: string;
    title: string;
    description: string;
    aiScore: number;
    patternTags: string[];
    warningForNextProjects?: string;
  };
  projectName?: string;
  className?: string;
}) {
  const scoreColor =
    insight.aiScore >= 80
      ? 'text-rose-300 bg-accent-rose/[0.15] ring-accent-rose/30'
      : insight.aiScore >= 60
      ? 'text-ink-700 bg-accent-amber/[0.15] ring-accent-amber/30'
      : 'text-ink-500 bg-accent-sky/[0.15] ring-accent-sky/30';
  return (
    <Card
      className={cn(
        'relative overflow-hidden bg-gradient-to-br from-white via-white to-brand-50/40',
        className,
      )}
    >
      <CardContent className="p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={cn(
                'inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1',
                scoreColor,
              )}
            >
              AI score {insight.aiScore}
            </span>
            {projectName ? <Badge variant="info">{projectName}</Badge> : null}
          </div>
        </div>
        <h4 className="mt-3 text-base font-semibold text-ink-900">
          {insight.title}
        </h4>
        <p className="mt-2 text-sm leading-relaxed text-ink-600">
          {insight.description}
        </p>
        {insight.warningForNextProjects ? (
          <div className="mt-4 rounded-xl border border-accent-amber/30 bg-accent-amber/10 p-4">
            <div className="flex items-start gap-2">
              <AlertTriangle className="mt-0.5 h-4 w-4 flex-shrink-0 text-ink-700" />
              <div>
                <div className="text-xs font-semibold uppercase tracking-wider text-ink-700">
                  Warning for next projects
                </div>
                <p className="mt-1 text-sm leading-relaxed text-ink-600">
                  {insight.warningForNextProjects}
                </p>
              </div>
            </div>
          </div>
        ) : null}
        {insight.patternTags?.length ? (
          <div className="mt-4 flex flex-wrap gap-1.5">
            {insight.patternTags.map((t) => (
              <Badge key={t} variant="muted">
                #{t}
              </Badge>
            ))}
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}
