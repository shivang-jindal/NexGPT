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
  Input,
} from '@/shared/components/ui';
import { InsightCard } from './AutopsyPage';
import { Brain, Search } from 'lucide-react';

export function InsightsPage() {
  const insights = useWorkOSStore((s) => s.insights);
  const projects = useWorkOSStore((s) => s.projects);
  const [query, setQuery] = useState('');

  const projectName = (id: string | undefined) =>
    id ? projects.find((p) => p.id === id)?.name ?? 'Cross-project' : 'Cross-project';

  const allTags = useMemo(() => {
    const s = new Set<string>();
    insights.forEach((i) => i.patternTags?.forEach((t) => s.add(t)));
    return Array.from(s);
  }, [insights]);

  const [selectedTag, setSelectedTag] = useState<string | null>(null);

  const filtered = useMemo(() => {
    let list = [...insights].sort((a, b) => b.aiScore - a.aiScore);
    if (selectedTag) {
      list = list.filter((i) => i.patternTags?.includes(selectedTag));
    }
    if (query.trim()) {
      const q = query.toLowerCase();
      list = list.filter(
        (i) =>
          i.title.toLowerCase().includes(q) ||
          i.description.toLowerCase().includes(q) ||
          i.patternTags?.some((t) => t.toLowerCase().includes(q)),
      );
    }
    return list;
  }, [insights, selectedTag, query]);

  const avgScore = insights.length
    ? Math.round(insights.reduce((a, b) => a + b.aiScore, 0) / insights.length)
    : 0;
  const highRisk = insights.filter((i) => i.aiScore >= 80).length;

  return (
    <div className="mx-auto max-w-7xl px-6 py-10">
      <header className="mb-8 flex flex-wrap items-start justify-between gap-6">
        <div>
          <div className="mb-2 inline-flex items-center gap-2 rounded-full bg-white/[0.10] px-3 py-1 text-xs font-medium text-ink-500 ring-1 ring-white/[0.12]">
            <Brain className="h-3.5 w-3.5" />
            AI Insights
          </div>
          <h1 className="text-3xl font-semibold tracking-tight text-ink-900">
            Insights &amp; warnings for next projects
          </h1>
          <p className="mt-2 max-w-2xl text-sm text-ink-500">
            AI pulls patterns across all completed projects. The highest-scoring
            insights are surfaced as warnings in every new project kickoff.
          </p>
        </div>
        <div className="grid grid-cols-3 gap-3">
          <Card>
            <CardContent className="p-4 text-center">
              <div className="text-xs font-medium uppercase tracking-wider text-ink-500">
                Insights
              </div>
              <div className="mt-1 text-2xl font-semibold text-ink-900">
                {insights.length}
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-4 text-center">
              <div className="text-xs font-medium uppercase tracking-wider text-ink-500">
                Avg score
              </div>
              <div className="mt-1 text-2xl font-semibold text-ink-700">
                {avgScore}
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-4 text-center">
              <div className="text-xs font-medium uppercase tracking-wider text-ink-500">
                High risk
              </div>
              <div className="mt-1 text-2xl font-semibold text-rose-300">
                {highRisk}
              </div>
            </CardContent>
          </Card>
        </div>
      </header>

      <Card className="mb-6">
        <CardContent className="flex flex-col gap-4 p-4 md:flex-row md:items-center">
          <div className="w-full md:max-w-sm">
            <Input
              placeholder="Search insights, tags, or descriptions…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              onClick={() => setSelectedTag(null)}
              className={
                'rounded-full px-3 py-1.5 text-xs font-medium transition-colors ' +
                (!selectedTag
                  ? 'bg-ink-800 text-ink-50'
                  : 'bg-night-900 text-ink-600 hover:bg-night-800')
              }
            >
              All tags
            </button>
            {allTags.map((t) => {
              const active = selectedTag === t;
              return (
                <button
                  key={t}
                  onClick={() => setSelectedTag(active ? null : t)}
                  className={
                    'rounded-full px-3 py-1.5 text-xs font-medium transition-colors ' +
                    (active
                      ? 'bg-ink-800 text-ink-50'
                      : 'bg-night-900 text-ink-600 hover:bg-night-800')
                  }
                >
                  #{t}
                </button>
              );
            })}
          </div>
          <div className="ml-auto text-xs text-ink-500">
            {filtered.length} result{filtered.length === 1 ? '' : 's'}
          </div>
        </CardContent>
      </Card>

      {filtered.length === 0 ? (
        <EmptyState
          icon={<Brain className="h-7 w-7" />}
          title="No insights match"
          description="Promote lessons from autopsies, or run an autopsy on a completed project to generate new insights."
        />
      ) : (
        <div className="grid gap-5 md:grid-cols-2">
          {filtered.map((ins) => (
            <InsightCard
              key={ins.id}
              insight={ins}
              projectName={projectName(ins.projectId)}
            />
          ))}
        </div>
      )}
    </div>
  );
}
