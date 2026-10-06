import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { useWorkOSStore } from '@/shared/store/useWorkOSStore';
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
  Button,
  Badge,
  Input,
  Textarea,
  EmptyState,
} from '@/shared/components/ui';
import { GitBranch, Plus, User, Clock, CheckCircle2 } from 'lucide-react';
import { format } from 'date-fns';
import type { Decision } from '@/shared/types';

export function ProjectDecisionsTab() {
  const { project: projectId = '' } = useParams();
  const decisions = useWorkOSStore((s) =>
    s.decisions.filter((d) => d.projectId === projectId),
  );
  const addDecision = useWorkOSStore((s) => s.addDecision);

  const [title, setTitle] = useState('');
  const [outcome, setOutcome] = useState('');
  const [context, setContext] = useState('');
  const [alternatives, setAlternatives] = useState('');
  const [decidedBy, setDecidedBy] = useState('');

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim() || !outcome.trim()) return;
    const altList = alternatives
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);
    addDecision({
      projectId,
      title: title.trim(),
      outcome: outcome.trim(),
      context: context.trim() || undefined,
      alternatives: altList.length ? altList : undefined,
      decidedBy: decidedBy.trim() || undefined,
      decidedAt: new Date().toISOString(),
    });
    setTitle('');
    setOutcome('');
    setContext('');
    setAlternatives('');
    setDecidedBy('');
  }

  return (
    <div className="animate-fade-in grid gap-6 lg:grid-cols-3">
      <section className="space-y-4 lg:col-span-2">
        {decisions.length === 0 ? (
          <EmptyState
            icon={<GitBranch className="h-6 w-6" />}
            title="No decisions logged"
            description="Record forks in the road — context, alternatives considered, and the final call."
          />
        ) : (
          [...decisions]
            .sort(
              (a, b) =>
                new Date(b.decidedAt).getTime() - new Date(a.decidedAt).getTime(),
            )
            .map((d) => (
              <DecisionCard key={d.id} decision={d} />
            ))
        )}
      </section>

      <section>
        <Card className="sticky top-6 h-fit">
          <CardHeader>
            <CardTitle>Log a decision</CardTitle>
            <CardDescription>
              Capture the context and outcome. Decisions appear in the project timeline.
            </CardDescription>
          </CardHeader>
          <CardContent className="pt-0">
            <form onSubmit={submit} className="space-y-4">
              <Input
                label="Decision title"
                placeholder="Adopt KMP for the shared SDK core"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
              <Textarea
                label="Outcome"
                placeholder="What did we decide to do, concretely?"
                value={outcome}
                onChange={(e) => setOutcome(e.target.value)}
              />
              <Textarea
                label="Context (optional)"
                placeholder="Why this decision, what problem it solves."
                value={context}
                onChange={(e) => setContext(e.target.value)}
              />
              <Textarea
                label="Alternatives considered (one per line, optional)"
                placeholder={'Kotlin Multiplatform\nTwo native codebases\nFlutter wrapper'}
                value={alternatives}
                onChange={(e) => setAlternatives(e.target.value)}
              />
              <Input
                label="Decided by (optional)"
                placeholder="Principal Eng"
                value={decidedBy}
                onChange={(e) => setDecidedBy(e.target.value)}
              />
              <Button
                type="submit"
                variant="primary"
                leftIcon={<Plus className="h-4 w-4" />}
                disabled={!title.trim() || !outcome.trim()}
                className="w-full"
              >
                Log decision
              </Button>
            </form>
          </CardContent>
        </Card>
      </section>
    </div>
  );
}

function DecisionCard({ decision }: { decision: Decision }) {
  return (
    <Card className="overflow-hidden">
      <div className="border-l-4 border-brand-500" />
      <CardContent className="p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="info">Decision</Badge>
              <CheckCircle2 className="h-4 w-4 text-ink-500" />
            </div>
            <h4 className="mt-2 text-lg font-semibold text-ink-900">
              {decision.title}
            </h4>
            <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-ink-500">
              <span className="inline-flex items-center gap-1">
                <Clock className="h-3 w-3" />
                {format(new Date(decision.decidedAt), 'MMM d, yyyy · HH:mm')}
              </span>
              {decision.decidedBy ? (
                <>
                  <span aria-hidden>·</span>
                  <span className="inline-flex items-center gap-1">
                    <User className="h-3 w-3" />
                    {decision.decidedBy}
                  </span>
                </>
              ) : null}
            </div>
          </div>
        </div>

        {decision.context ? (
          <div className="mt-4">
            <div className="mb-1 text-xs font-semibold uppercase tracking-wider text-ink-500">
              Context
            </div>
            <p className="text-sm leading-relaxed text-ink-700">{decision.context}</p>
          </div>
        ) : null}

        {decision.alternatives && decision.alternatives.length > 0 ? (
          <div className="mt-4">
            <div className="mb-2 text-xs font-semibold uppercase tracking-wider text-ink-500">
              Alternatives considered
            </div>
            <ul className="flex flex-wrap gap-1.5">
              {decision.alternatives.map((a, i) => (
                <li
                  key={i}
                  className="rounded-lg bg-night-900 px-2.5 py-1 text-xs text-ink-600 ring-1 ring-inset ring-white/10"
                >
                  {a}
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        <div className="mt-5 rounded-xl border border-brand-100 bg-brand-50/60 p-4">
          <div className="mb-1 text-xs font-semibold uppercase tracking-wider text-brand-700">
            Outcome
          </div>
          <p className="text-sm leading-relaxed text-brand-900">{decision.outcome}</p>
        </div>
      </CardContent>
    </Card>
  );
}
