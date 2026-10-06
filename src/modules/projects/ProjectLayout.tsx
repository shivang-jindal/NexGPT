import { NavLink, Outlet, useParams, useNavigate } from 'react-router-dom';
import { useWorkOSStore } from '@/shared/store/useWorkOSStore';
import { cn } from '@/shared/utils/cn';
import { Badge } from '@/shared/components/ui/Badge';
import { Button } from '@/shared/components/ui/Button';
import {
  LayoutDashboard,
  ListChecks,
  ClipboardList,
  Image as ImageIcon,
  BookOpen,
  GitBranch,
  AlertTriangle,
  Clock,
  Brain,
  ArrowLeft,
  FolderKanban,
} from 'lucide-react';
import { format, differenceInCalendarDays } from 'date-fns';
import type { ProjectStatus } from '@/shared/types';

const tabs: {
  to: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { to: '', label: 'Overview', icon: LayoutDashboard },
  { to: 'requirements', label: 'Requirements', icon: ListChecks },
  { to: 'tasks', label: 'Tasks', icon: ClipboardList },
  { to: 'captures', label: 'Captures', icon: ImageIcon },
  { to: 'context', label: 'Context', icon: BookOpen },
  { to: 'decisions', label: 'Decisions', icon: GitBranch },
  { to: 'blockers', label: 'Blockers', icon: AlertTriangle },
  { to: 'timeline', label: 'Timeline', icon: Clock },
  { to: 'autopsy', label: 'Autopsy', icon: Brain },
];

/** Badge tone per project status. */
const statusBadge: Record<ProjectStatus, 'default' | 'success' | 'warning' | 'info'> = {
  planning: 'default',
  active: 'info',
  paused: 'warning',
  'on-hold': 'warning',
  done: 'success',
  completed: 'success',
  archived: 'default',
};

export function ProjectLayout() {
  const { project: projectId = '' } = useParams();
  const navigate = useNavigate();
  const project = useWorkOSStore((s) => s.getProject(projectId));
  const openBlockers = useWorkOSStore((s) =>
    s.blockers.filter((b) => b.projectId === projectId && b.status === 'open').length,
  );
  const taskCount = useWorkOSStore((s) => s.tasks.filter((t) => t.projectId === projectId).length);
  const decisionCount = useWorkOSStore(
    (s) => s.decisions.filter((d) => d.projectId === projectId).length,
  );

  if (!project) {
    return (
      <div className="mx-auto max-w-6xl p-10 text-center">
        <p className="text-ink-500">Project not found.</p>
      </div>
    );
  }

  const progress = project.totalTasks
    ? Math.round(((project.doneTasks ?? 0) / project.totalTasks) * 100)
    : 0;

  const deadlineLabel = (() => {
    if (!project.deadline) return null;
    const days = differenceInCalendarDays(new Date(project.deadline), new Date());
    if (project.status === 'done') return 'Shipped';
    if (days < 0) return `${Math.abs(days)}d overdue`;
    if (days === 0) return 'Due today';
    return `${days}d left`;
  })();

  return (
    <div className="min-h-screen bg-surface-soft">
      <div className="border-b border-white/10 bg-surface">
        <div className="mx-auto max-w-7xl px-6 pt-6">
          <Button
            variant="ghost"
            size="sm"
            leftIcon={<ArrowLeft className="h-4 w-4" />}
            onClick={() => navigate('/projects')}
          >
            All projects
          </Button>
          <div className="mt-4 flex flex-wrap items-start justify-between gap-4 pb-6">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex h-11 w-11 items-center justify-center rounded-xl2 bg-brand-50 text-brand-700 ring-1 ring-brand-100">
                  <FolderKanban className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h1 className="truncate text-2xl font-semibold text-ink-900">
                      {project.name}
                    </h1>
                    <Badge variant={statusBadge[project.status]}>
                      {project.status}
                    </Badge>
                    {deadlineLabel ? (
                      <Badge
                        variant={
                          deadlineLabel.includes('overdue')
                            ? 'danger'
                            : deadlineLabel.includes('today') ||
                              /^[12]d/.test(deadlineLabel)
                            ? 'warning'
                            : 'muted'
                        }
                      >
                        {deadlineLabel}
                      </Badge>
                    ) : null}
                  </div>
                  {project.description ? (
                    <p className="mt-1 max-w-2xl truncate text-sm text-ink-500">
                      {project.description}
                    </p>
                  ) : null}
                </div>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <ProgressPill
                label="Progress"
                value={progress}
                right={`${project.doneTasks ?? 0}/${project.totalTasks ?? 0}`}
              />
              {project.deadline ? (
                <div className="rounded-xl border border-white/10 bg-surface-soft px-4 py-2 text-right">
                  <div className="text-[11px] uppercase tracking-wider text-ink-500">
                    Deadline
                  </div>
                  <div className="text-sm font-semibold text-ink-900">
                    {format(new Date(project.deadline), 'MMM d, yyyy')}
                  </div>
                </div>
              ) : null}
            </div>
          </div>
          <nav aria-label="Project tabs" className="-mb-px">
            <ul className="flex flex-nowrap gap-1 overflow-x-auto pb-1">
              {tabs.map((t) => {
                const Icon = t.icon;
                const extraCount =
                  t.to === 'tasks'
                    ? taskCount || undefined
                    : t.to === 'blockers'
                    ? openBlockers || undefined
                    : t.to === 'decisions'
                    ? decisionCount || undefined
                    : undefined;
                return (
                  <li key={t.to} className="flex-shrink-0">
                    <NavLink
                      to={t.to}
                      end={t.to === ''}
                      className={({ isActive }) =>
                        cn(
                          'group relative inline-flex items-center gap-2 whitespace-nowrap rounded-t-xl px-4 py-2.5 text-sm font-medium transition-colors',
                          isActive
                            ? 'text-brand-700'
                            : 'text-ink-500 hover:text-ink-800 hover:bg-night-900',
                        )
                      }
                    >
                      {({ isActive }) => (
                        <>
                          <Icon
                            className={cn(
                              'h-4 w-4',
                              isActive ? 'text-brand-600' : 'text-ink-600',
                            )}
                          />
                          <span>{t.label}</span>
                          {extraCount ? (
                            <span
                              className={cn(
                                'inline-flex h-5 min-w-[20px] items-center justify-center rounded-full px-1.5 text-[11px] font-semibold',
                                t.to === 'blockers' && extraCount > 0
                                  ? 'bg-accent-rose/[0.15] text-rose-300'
                                  : 'bg-night-800 text-ink-700',
                              )}
                            >
                              {extraCount}
                            </span>
                          ) : null}
                          {isActive ? (
                            <span className="absolute inset-x-3 bottom-0 h-0.5 rounded-full bg-brand-600" />
                          ) : null}
                        </>
                      )}
                    </NavLink>
                  </li>
                );
              })}
            </ul>
          </nav>
        </div>
      </div>
      <main className="mx-auto max-w-7xl px-6 py-8">
        <Outlet />
      </main>
    </div>
  );
}

function ProgressPill({
  label,
  value,
  right,
}: {
  label: string;
  value: number;
  right?: string;
}) {
  const capped = Math.max(0, Math.min(100, value));
  return (
    <div className="rounded-xl border border-white/10 bg-surface-soft px-4 py-2">
      <div className="flex items-center justify-between text-[11px] uppercase tracking-wider text-ink-500">
        <span>{label}</span>
        {right ? <span className="text-ink-600">{right}</span> : null}
      </div>
      <div className="mt-1 flex items-center gap-2">
        <div className="h-2 w-32 overflow-hidden rounded-full bg-night-800">
          <div
            className="h-full rounded-full bg-brand-600 transition-[width] duration-500"
            style={{ width: `${capped}%` }}
          />
        </div>
        <span className="text-sm font-semibold text-ink-900">{capped}%</span>
      </div>
    </div>
  );
}
