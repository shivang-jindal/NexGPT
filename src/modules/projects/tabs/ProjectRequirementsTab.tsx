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
  Progress,
} from '@/shared/components/ui';
import {
  ListChecks,
  AlertTriangle,
  Info,
  ShieldAlert,
  ChevronRight,
} from 'lucide-react';
import type { Requirement, RadarFinding } from '@/shared/types';
import { cn } from '@/shared/utils/cn';

export function ProjectRequirementsTab() {
  const { project: projectId = '' } = useParams();
  const reqs = useWorkOSStore((s) =>
    s.requirements.filter((r) => r.projectId === projectId),
  );
  const radar = useWorkOSStore((s) => s.radarFindings);

  return (
    <div className="animate-fade-in grid gap-6 lg:grid-cols-3">
      <section className="lg:col-span-2">
        <Card>
          <CardHeader className="flex-row items-center justify-between gap-4 space-y-0">
            <div>
              <CardTitle>Requirements</CardTitle>
              <CardDescription>
                Approved, draft, and rejected items tracked for this project.
              </CardDescription>
            </div>
            <Badge variant="info">{reqs.length} total</Badge>
          </CardHeader>
          <CardContent className="pt-0">
            {reqs.length === 0 ? (
              <EmptyState
                icon={<ListChecks className="h-6 w-6" />}
                title="No requirements yet"
                description="Add features, compliance rules, and constraints to start tracking coverage."
              />
            ) : (
              <ul className="space-y-3">
                {reqs.map((r) => (
                  <RequirementRow key={r.id} req={r} />
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </section>

      <section>
        <RadarFindingsList
          findings={radar.filter(
            (f) => reqs.some((r) => r.id === f.requirementId),
          )}
        />
      </section>
    </div>
  );
}

function RequirementRow({ req }: { req: Requirement }) {
  const prioColor: Record<Requirement['priority'], 'low' | 'medium' | 'high' | 'critical'> = {
    low: 'low',
    medium: 'medium',
    high: 'high',
    urgent: 'critical',
    critical: 'critical',
  };
  const statusColor: Partial<
    Record<Requirement['status'], 'default' | 'success' | 'danger' | 'muted' | 'info' | 'warning'>
  > = {
    draft: 'muted',
    open: 'info',
    new: 'info',
    ambiguous: 'warning',
    investigating: 'warning',
    in_progress: 'warning',
    approved: 'success',
    accepted: 'success',
    done: 'success',
    rejected: 'danger',
  };
  return (
    <li className="rounded-xl2 border border-white/10 bg-surface p-5 shadow-soft transition-shadow hover:shadow-card">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant={prioColor[req.priority]}>
            {req.priority.charAt(0).toUpperCase() + req.priority.slice(1)} priority
          </Badge>
          {req.category ? (
            <Badge variant="default">{req.category}</Badge>
          ) : null}
          <Badge variant={statusColor[req.status] ?? 'default'}>{req.status}</Badge>
        </div>
        <ChevronRight className="h-4 w-4 flex-shrink-0 text-ink-600" />
      </div>
      <h4 className="mt-3 font-semibold text-ink-900">{req.title}</h4>
      {req.description ? (
        <p className="mt-1.5 text-sm leading-relaxed text-ink-600">
          {req.description}
        </p>
      ) : null}
    </li>
  );
}

export function RadarFindingsList({ findings }: { findings: RadarFinding[] }) {
/**
 * Presentation per finding severity. `Partial` because `FindingSeverity` is a
 * deliberate superset (legacy uppercase + `info`/`warning`); anything unmapped
 * falls back to {@link FALLBACK_SEVERITY}.
 */
const severityMeta: Partial<
  Record<
    RadarFinding['severity'],
    { label: string; tone: 'info' | 'warning' | 'danger'; icon: React.ComponentType<{ className?: string }>; accent: string }
  >
> = {
  low: { label: 'Low', tone: 'info', icon: Info, accent: 'before:bg-accent-sky' },
  medium: { label: 'Medium', tone: 'warning', icon: AlertTriangle, accent: 'before:bg-accent-amber' },
  high: { label: 'High', tone: 'danger', icon: ShieldAlert, accent: 'before:bg-accent-rose' },
  critical: {
    label: 'Critical',
    tone: 'danger',
    icon: ShieldAlert,
    accent: 'before:bg-accent-rose',
  },
  info: {
    label: 'Info',
    tone: 'info',
    icon: Info,
    accent: 'before:bg-accent-sky',
  },
  warning: {
    label: 'Warning',
    tone: 'warning',
    icon: AlertTriangle,
    accent: 'before:bg-accent-amber',
  },
};

const FALLBACK_SEVERITY = {
  label: 'Info',
  tone: 'info' as const,
  icon: Info,
  accent: 'before:bg-accent-sky',
};
  return (
    <Card className="sticky top-6 h-fit">
      <CardHeader>
        <CardTitle>Radar findings</CardTitle>
        <CardDescription>
          Auto-detected gaps in requirements coverage.
        </CardDescription>
      </CardHeader>
      <CardContent className="pt-0">
        {findings.length === 0 ? (
          <EmptyState
            icon={<ShieldAlert className="h-6 w-6" />}
            title="All good"
            description="No issues surfaced by Radar for this project's requirements."
          />
        ) : (
          <>
            <div className="mb-4 grid grid-cols-3 gap-2">
              <MiniStat
                tone="info"
                label="Info"
                value={findings.filter((f) => f.severity === 'info').length}
              />
              <MiniStat
                tone="warning"
                label="Warnings"
                value={findings.filter((f) => f.severity === 'warning').length}
              />
              <MiniStat
                tone="danger"
                label="Critical"
                value={findings.filter((f) => f.severity === 'critical').length}
              />
            </div>
            <div className="mb-4">
              <Progress
                value={findings.filter((f) => f.severity !== 'critical').length}
                max={Math.max(1, findings.length)}
                variant="success"
              />
            </div>
            <ul className="space-y-3">
              {findings.map((f) => {
                const meta = severityMeta[f.severity] ?? FALLBACK_SEVERITY;
                const Icon = meta.icon;
                return (
                  <li
                    key={f.id}
                    className={cn(
                      'relative overflow-hidden rounded-xl border border-white/10 bg-surface p-4 shadow-soft',
                      'before:absolute before:inset-y-0 before:left-0 before:w-1',
                      meta.accent,
                    )}
                  >
                    <div className="flex items-start gap-3">
                      <div
                        className={cn(
                          'flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg',
                          f.severity === 'critical'
                            ? 'bg-accent-rose/[0.15] text-rose-300'
                            : f.severity === 'warning'
                            ? 'bg-accent-amber/[0.15] text-ink-700'
                            : 'bg-accent-sky/[0.15] text-ink-500',
                        )}
                      >
                        <Icon className="h-4 w-4" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <h5 className="truncate text-sm font-semibold text-ink-900">
                            {f.title}
                          </h5>
                          <Badge variant={meta.tone}>{meta.label}</Badge>
                        </div>
                        {f.description ? (
                          <p className="mt-1 text-xs leading-relaxed text-ink-600">
                            {f.description}
                          </p>
                        ) : null}
                        <div className="mt-2 text-[11px] uppercase tracking-wider text-ink-600">
                          {f.source}
                        </div>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </CardContent>
    </Card>
  );
}

function MiniStat({
  tone,
  label,
  value,
}: {
  tone: 'info' | 'warning' | 'danger';
  label: string;
  value: number;
}) {
  const color =
    tone === 'danger'
      ? 'text-rose-300 bg-accent-rose/10'
      : tone === 'warning'
      ? 'text-ink-700 bg-accent-amber/10'
      : 'text-ink-500 bg-accent-sky/10';
  return (
    <div className={cn('rounded-xl p-3 text-center', color)}>
      <div className="text-xl font-semibold">{value}</div>
      <div className="text-[11px] uppercase tracking-wider text-ink-500">{label}</div>
    </div>
  );
}
