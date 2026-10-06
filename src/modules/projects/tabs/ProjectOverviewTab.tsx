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
  Progress,
  Badge,
  EmptyState,
} from '@/shared/components/ui';
import {
  CheckCircle2,
  AlertTriangle,
  Clock,
  CalendarDays,
  Users,
  TrendingUp,
  ListTodo,
  Brain,
  ChevronRight,
  Flag,
} from 'lucide-react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip as ReTooltip,
  ResponsiveContainer,
  CartesianGrid,
} from 'recharts';
import { format, differenceInDays, differenceInCalendarDays } from 'date-fns';
import type { Task } from '@/shared/types';

export function ProjectOverviewTab() {
  const { project: projectId = '' } = useParams();
  const navigate = useNavigate();
  const project = useWorkOSStore((s) => s.getProject(projectId));
  const tasks = useWorkOSStore((s) => s.tasks.filter((t) => t.projectId === projectId));
  const blockers = useWorkOSStore((s) => s.blockers.filter((b) => b.projectId === projectId));
  const decisions = useWorkOSStore((s) =>
    s.decisions.filter((d) => d.projectId === projectId),
  );
  const timeline = useWorkOSStore((s) =>
    s.timelineEvents.filter((t) => t.projectId === projectId),
  );
  const autopsy = useWorkOSStore((s) => s.getAutopsiesForProject(projectId).slice(-1)[0]);

  if (!project) return null;

  const taskDoneRate = project.totalTasks
    ? Math.round(((project.doneTasks ?? 0) / project.totalTasks) * 100)
    : 0;
  const blockerOpen = blockers.filter((b) => b.status === 'open').length;
  const blockerResolved = blockers.filter((b) => b.status === 'resolved').length;

  const deadlineInfo = (() => {
    if (!project.deadline) return null;
    const days = differenceInCalendarDays(new Date(project.deadline), new Date());
    if (project.status === 'done') {
      return { tone: 'success' as const, label: 'Shipped', sub: `Completed on ${format(new Date(project.endedAt ?? project.deadline), 'MMM d')}` };
    }
    if (days < 0) {
      return { tone: 'danger' as const, label: `${Math.abs(days)}d overdue`, sub: 'Reassess deadline or scope' };
    }
    if (days === 0) {
      return { tone: 'warning' as const, label: 'Due today', sub: 'Final push' };
    }
    if (days <= 3) {
      return { tone: 'warning' as const, label: `${days}d left`, sub: 'Check open blockers' };
    }
    return { tone: 'info' as const, label: `${days}d left`, sub: `Due ${format(new Date(project.deadline), 'MMM d')}` };
  })();

  const taskStatusBuckets = [
    { name: 'Todo', value: tasks.filter((t) => t.status === 'todo').length, color: '#4a4a52' },
    { name: 'In progress', value: tasks.filter((t) => t.status === 'in_progress').length, color: '#8a8f98' },
    { name: 'Blocked', value: tasks.filter((t) => t.status === 'blocked').length, color: '#e06c75' },
    { name: 'Done', value: tasks.filter((t) => t.status === 'done').length, color: '#d6dae0' },
  ];

  const recentTasks = [...tasks]
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
    .slice(0, 5);

  const duration =
    project.startedAt
      ? differenceInDays(
          project.endedAt ? new Date(project.endedAt) : new Date(),
          new Date(project.startedAt),
        )
      : 0;

  return (
    <div className="animate-fade-in space-y-6">
      <section>
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          <StatCard
            label="Progress"
            value={`${taskDoneRate}%`}
            hint={`${project.doneTasks} of ${project.totalTasks} tasks done`}
            icon={<TrendingUp className="h-5 w-5" />}
          />
          <StatCard
            label="Open blockers"
            value={blockerOpen}
            hint={blockerResolved ? `${blockerResolved} resolved` : 'None resolved yet'}
            icon={<AlertTriangle className="h-5 w-5" />}
          />
          <StatCard
            label="Duration"
            value={project.startedAt ? `${Math.max(1, duration)}d` : 'â€”'}
            hint={
              project.startedAt
                ? `Started ${format(new Date(project.startedAt), 'MMM d')}`
                : 'Not started'
            }
            icon={<CalendarDays className="h-5 w-5" />}
          />
          <Card>
            <CardContent className="p-5">
              <div className="flex items-start justify-between">
                <div className="flex flex-col gap-1">
                  <span className="text-xs font-medium uppercase tracking-wider text-ink-500">
                    Deadline
                  </span>
                  {deadlineInfo ? (
                    <>
                      <span
                        className={
                          'text-2xl font-semibold ' +
                          (deadlineInfo.tone === 'danger'
                            ? 'text-rose-300'
                            : deadlineInfo.tone === 'warning'
                            ? 'text-ink-700'
                            : deadlineInfo.tone === 'success'
                            ? 'text-ink-500'
                            : 'text-ink-500')
                        }
                      >
                        {deadlineInfo.label}
                      </span>
                      <span className="text-xs text-ink-500">
                        {deadlineInfo.sub}
                      </span>
                    </>
                  ) : (
                    <span className="text-2xl font-semibold text-ink-900">â€”</span>
                  )}
                </div>
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/[0.08] text-ink-700">
                  <Flag className="h-5 w-5" />
                </div>
              </div>
            </CardContent>
          </Card>
        </div>
      </section>

      <section className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader className="flex-row items-center justify-between gap-4 space-y-0">
            <div>
              <CardTitle>Tasks progress</CardTitle>
              <CardDescription>Status breakdown across all tasks</CardDescription>
            </div>
            <Badge variant="info">{tasks.length} tracked</Badge>
          </CardHeader>
          <CardContent>
            <div className="h-64 w-full">
              {tasks.length === 0 ? (
                <EmptyState
                  icon={<ListTodo className="h-6 w-6" />}
                  title="No tasks yet"
                  description="Head to the Tasks tab to start building out the project."
                  action={
                    <Button
                      size="sm"
                      variant="primary"
                      rightIcon={<ChevronRight className="h-3.5 w-3.5" />}
                      onClick={() => navigate(`/projects/${projectId}/tasks`)}
                    >
                      Add tasks
                    </Button>
                  }
                />
              ) : (
                <ResponsiveContainer>
                  <BarChart data={taskStatusBuckets} margin={{ top: 8, right: 16, bottom: 0, left: -16 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.09)" vertical={false} />
                    <XAxis dataKey="name" tick={{ fontSize: 12, fill: '#a8aeb6' }} axisLine={false} tickLine={false} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 12, fill: '#a8aeb6' }} axisLine={false} tickLine={false} />
                    <ReTooltip
                      cursor={{ fill: 'rgba(85,102,255,0.05)' }}
                      contentStyle={{ borderRadius: 12, backgroundColor: '#131313', border: '1px solid rgba(255,255,255,0.10)', color: '#c2c7ce' }}
                    />
                    <Bar dataKey="value" radius={[8, 8, 0, 0]} barSize={40}>
                      {taskStatusBuckets.map((d, i) => (
                        <rect key={i} fill={d.color} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              )}
            </div>
            <div className="mt-4 space-y-3">
              <Progress
                value={project.doneTasks}
                max={project.totalTasks || 1}
                showLabel
              />
            </div>
          </CardContent>
        </Card>

        <div className="flex flex-col gap-6">
          <Card>
            <CardHeader>
              <CardTitle>Quick actions</CardTitle>
            </CardHeader>
            <CardContent className="pt-0">
              <div className="flex flex-col gap-2">
                <Button
                  variant="outline"
                  className="justify-start"
                  leftIcon={<ListTodo className="h-4 w-4" />}
                  onClick={() => navigate(`/projects/${projectId}/tasks`)}
                >
                  Add a new task
                </Button>
                <Button
                  variant="outline"
                  className="justify-start"
                  leftIcon={<AlertTriangle className="h-4 w-4" />}
                  onClick={() => navigate(`/projects/${projectId}/blockers`)}
                >
                  Raise a blocker
                </Button>
                <Button
                  variant="outline"
                  className="justify-start"
                  leftIcon={<GitBranchIcon />}
                  onClick={() => navigate(`/projects/${projectId}/decisions`)}
                >
                  Log a decision
                </Button>
                {project.status === 'done' ? (
                  <Button
                    variant="primary"
                    className="justify-start"
                    leftIcon={<Brain className="h-4 w-4" />}
                    onClick={() => navigate(`/projects/${projectId}/autopsy`)}
                  >
                    {autopsy ? 'Review Autopsy' : 'Run Autopsy'}
                  </Button>
                ) : null}
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Decisions &amp; timeline</CardTitle>
            </CardHeader>
            <CardContent className="pt-0">
              <ul className="space-y-3 text-sm">
                <li className="flex items-center justify-between">
                  <span className="flex items-center gap-2 text-ink-600">
                    <Users className="h-4 w-4 text-ink-600" />
                    Decisions logged
                  </span>
                  <span className="font-semibold text-ink-900">{decisions.length}</span>
                </li>
                <li className="flex items-center justify-between">
                  <span className="flex items-center gap-2 text-ink-600">
                    <Clock className="h-4 w-4 text-ink-600" />
                    Timeline events
                  </span>
                  <span className="font-semibold text-ink-900">{timeline.length}</span>
                </li>
                <li className="flex items-center justify-between">
                  <span className="flex items-center gap-2 text-ink-600">
                    <CheckCircle2 className="h-4 w-4 text-ink-600" />
                    Blocker resolve rate
                  </span>
                  <span className="font-semibold text-ink-900">
                    {blockers.length
                      ? `${Math.round((blockerResolved / blockers.length) * 100)}%`
                      : 'â€”'}
                  </span>
                </li>
              </ul>
            </CardContent>
          </Card>
        </div>
      </section>

      <section className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader className="flex-row items-center justify-between gap-4 space-y-0">
            <div>
              <CardTitle>Recent tasks</CardTitle>
              <CardDescription>Latest additions and updates.</CardDescription>
            </div>
            <Button
              size="sm"
              variant="ghost"
              rightIcon={<ChevronRight className="h-3.5 w-3.5" />}
              onClick={() => navigate(`/projects/${projectId}/tasks`)}
            >
              All tasks
            </Button>
          </CardHeader>
          <CardContent className="pt-0">
            {recentTasks.length === 0 ? (
              <EmptyState
                icon={<ListTodo className="h-6 w-6" />}
                title="Nothing here yet"
                description="Create tasks on the Tasks tab."
              />
            ) : (
              <ul className="divide-y divide-white/[0.08]">
                {recentTasks.map((t) => (
                  <TaskRow key={t.id} task={t} />
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex-row items-center justify-between gap-4 space-y-0">
            <div>
              <CardTitle>Open blockers</CardTitle>
              <CardDescription>Items that need escalation.</CardDescription>
            </div>
            <Button
              size="sm"
              variant="ghost"
              rightIcon={<ChevronRight className="h-3.5 w-3.5" />}
              onClick={() => navigate(`/projects/${projectId}/blockers`)}
            >
              All blockers
            </Button>
          </CardHeader>
          <CardContent className="pt-0">
            {blockerOpen === 0 ? (
              <EmptyState
                icon={<CheckCircle2 className="h-6 w-6" />}
                title="All clear"
                description="No open blockers at the moment."
              />
            ) : (
              <ul className="space-y-3">
                {blockers
                  .filter((b) => b.status === 'open')
                  .slice(0, 5)
                  .map((b) => (
                    <li
                      key={b.id}
                      className="rounded-xl border border-white/10 bg-surface-soft p-4"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-start gap-2">
                          <AlertTriangle className="mt-0.5 h-4 w-4 flex-shrink-0 text-rose-300" />
                          <div>
                            <div className="font-medium text-ink-900">{b.title}</div>
                            {b.raisedBy ? (
                              <div className="text-xs text-ink-500">
                                Raised by {b.raisedBy}
                              </div>
                            ) : null}
                          </div>
                        </div>
                        <Badge variant="danger">Open</Badge>
                      </div>
                    </li>
                  ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </section>
    </div>
  );
}

function TaskRow({ task }: { task: Task }) {
  const update = useWorkOSStore((s) => s.updateTaskStatus);
  const variant: Record<Task['status'], 'default' | 'muted' | 'info' | 'success' | 'warning' | 'danger'> = {
    todo: 'muted',
    in_progress: 'info',
    review: 'warning',
    blocked: 'danger',
    done: 'success',
    cancelled: 'default',
  };
  return (
    <li className="flex items-center justify-between py-3">
      <div className="min-w-0 flex-1 pr-4">
        <div className="truncate font-medium text-ink-900">{task.title}</div>
        {task.assignee ? (
          <div className="mt-0.5 text-xs text-ink-500">Assigned to {task.assignee}</div>
        ) : null}
      </div>
      <select
        value={task.status}
        onChange={(e) => update(task.id, e.target.value as Task['status'])}
        className="rounded-lg border border-white/10 bg-surface px-2.5 py-1.5 text-xs font-medium shadow-soft focus:outline-none focus:ring-2 focus:ring-brand-500/20"
      >
        <option value="todo">Todo</option>
        <option value="in_progress">In progress</option>
        <option value="blocked">Blocked</option>
        <option value="done">Done</option>
      </select>
      <span className="ml-3">
        <Badge variant={variant[task.status] as any}>{task.status.replace('_', ' ')}</Badge>
      </span>
    </li>
  );
}

function GitBranchIcon() {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="h-4 w-4"
    >
      <line x1="6" y1="3" x2="6" y2="15"></line>
      <circle cx="18" cy="6" r="3"></circle>
      <circle cx="6" cy="18" r="3"></circle>
      <path d="M18 9a9 9 0 0 1-9 9"></path>
    </svg>
  );
}
