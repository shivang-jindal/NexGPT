import { useMemo, useState } from 'react';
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
  EmptyState,
  Progress,
} from '@/shared/components/ui';
import {
  ClipboardList,
  Plus,
  CheckCircle2,
  Circle,
  CircleDot,
  OctagonAlert,
  Filter,
} from 'lucide-react';
import type { Task, TaskStatus } from '@/shared/types';
import { cn } from '@/shared/utils/cn';
import { format } from 'date-fns';

const statuses: { key: TaskStatus | 'all'; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'todo', label: 'Todo' },
  { key: 'in_progress', label: 'In progress' },
  { key: 'blocked', label: 'Blocked' },
  { key: 'done', label: 'Done' },
];

export function ProjectTasksTab() {
  const { project: projectId = '' } = useParams();
  const tasks = useWorkOSStore((s) => s.tasks.filter((t) => t.projectId === projectId));
  const addTask = useWorkOSStore((s) => s.addTask);
  const updateTaskStatus = useWorkOSStore((s) => s.updateTaskStatus);

  const [filter, setFilter] = useState<TaskStatus | 'all'>('all');
  const [title, setTitle] = useState('');
  const [assignee, setAssignee] = useState('');
  const [error, setError] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const list = [...tasks].sort(
      (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime(),
    );
    return filter === 'all' ? list : list.filter((t) => t.status === filter);
  }, [tasks, filter]);

  const counts = {
    todo: tasks.filter((t) => t.status === 'todo').length,
    in_progress: tasks.filter((t) => t.status === 'in_progress').length,
    blocked: tasks.filter((t) => t.status === 'blocked').length,
    done: tasks.filter((t) => t.status === 'done').length,
  };

  const project = useWorkOSStore((s) => s.getProject(projectId));
  const overallDone = project?.doneTasks ?? counts.done;
  const overallTotal = Math.max(project?.totalTasks ?? 0, tasks.length);

  function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) {
      setError('Title is required');
      return;
    }
    addTask({
      projectId,
      title: title.trim(),
      status: 'todo',
      assignee: assignee.trim() || undefined,
    });
    setTitle('');
    setAssignee('');
    setError(null);
  }

  return (
    <div className="animate-fade-in space-y-6">
      <section className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
        <StatusCard tone="muted" label="Todo" value={counts.todo} icon={<Circle className="h-5 w-5" />} />
        <StatusCard tone="info" label="In progress" value={counts.in_progress} icon={<CircleDot className="h-5 w-5" />} />
        <StatusCard tone="danger" label="Blocked" value={counts.blocked} icon={<OctagonAlert className="h-5 w-5" />} />
        <StatusCard tone="success" label="Done" value={counts.done} icon={<CheckCircle2 className="h-5 w-5" />} />
      </section>

      <section className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader className="flex-row flex-wrap items-center justify-between gap-4 space-y-0">
            <div>
              <CardTitle>Tasks</CardTitle>
              <CardDescription>
                Work items driving this project forward.
              </CardDescription>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Filter className="h-4 w-4 text-ink-600" />
              {statuses.map((s) => {
                const active = filter === s.key;
                return (
                  <button
                    key={s.key}
                    onClick={() => setFilter(s.key)}
                    className={cn(
                      'rounded-full px-3 py-1.5 text-xs font-medium transition-colors',
                      active ? 'bg-ink-800 text-ink-50' : 'bg-night-900 text-ink-600 hover:bg-night-800',
                    )}
                  >
                    {s.label}
                  </button>
                );
              })}
            </div>
          </CardHeader>
          <CardContent className="pt-0">
            <div className="mb-5">
              <Progress
                value={overallDone}
                max={Math.max(1, overallTotal)}
                showLabel
                size="lg"
              />
            </div>
            {filtered.length === 0 ? (
              <EmptyState
                icon={<ClipboardList className="h-6 w-6" />}
                title="No tasks match this filter"
                description="Try another filter or add a new task below."
              />
            ) : (
              <ul className="divide-y divide-white/[0.08]">
                {filtered.map((t) => (
                  <TaskItem key={t.id} task={t} onUpdate={updateTaskStatus} />
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Add a task</CardTitle>
            <CardDescription>
              Quick capture form — add more details later.
            </CardDescription>
          </CardHeader>
          <CardContent className="pt-0">
            <form onSubmit={handleAdd} className="space-y-4">
              <Input
                label="Title"
                placeholder="Wire up error boundary for billing flow"
                value={title}
                onChange={(e) => {
                  setTitle(e.target.value);
                  setError(null);
                }}
                error={error ?? undefined}
              />
              <Input
                label="Assignee"
                placeholder="Optional — Ava, Noah, Maya"
                value={assignee}
                onChange={(e) => setAssignee(e.target.value)}
              />
              <Button
                type="submit"
                variant="primary"
                size="md"
                leftIcon={<Plus className="h-4 w-4" />}
                className="w-full"
              >
                Add task
              </Button>
            </form>
          </CardContent>
        </Card>
      </section>
    </div>
  );
}

function TaskItem({
  task,
  onUpdate,
}: {
  task: Task;
  onUpdate: (id: string, status: TaskStatus) => void;
}) {
  const meta: Record<
    TaskStatus,
    { icon: React.ComponentType<{ className?: string }>; tone: string; badge: 'default' | 'success' | 'warning' | 'danger' | 'muted' | 'info' }
  > = {
    todo: { icon: Circle, tone: 'text-ink-600', badge: 'muted' },
    in_progress: { icon: CircleDot, tone: 'text-brand-600', badge: 'info' },
    review: { icon: CircleDot, tone: 'text-ink-700', badge: 'warning' },
    blocked: { icon: OctagonAlert, tone: 'text-rose-300', badge: 'danger' },
    done: { icon: CheckCircle2, tone: 'text-ink-500', badge: 'success' },
    cancelled: { icon: Circle, tone: 'text-ink-600', badge: 'default' },
  };
  const Icon = meta[task.status].icon;
  return (
    <li className="group flex flex-wrap items-center justify-between gap-4 py-4">
      <div className="flex min-w-0 items-start gap-3">
        <Icon className={cn('mt-0.5 h-5 w-5 flex-shrink-0', meta[task.status].tone)} />
        <div className="min-w-0">
          <div
            className={cn(
              'font-medium text-ink-900',
              task.status === 'done' && 'line-through text-ink-600',
            )}
          >
            {task.title}
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-ink-500">
            <span>Created {format(new Date(task.createdAt), 'MMM d')}</span>
            {task.assignee ? (
              <>
                <span aria-hidden>·</span>
                <span>@ {task.assignee}</span>
              </>
            ) : null}
            {task.dueDate ? (
              <>
                <span aria-hidden>·</span>
                <span>Due {format(new Date(task.dueDate), 'MMM d')}</span>
              </>
            ) : null}
          </div>
        </div>
      </div>
      <div className="flex items-center gap-2">
        <select
          value={task.status}
          onChange={(e) => onUpdate(task.id, e.target.value as TaskStatus)}
          className="rounded-lg border border-white/10 bg-surface px-2.5 py-1.5 text-xs font-medium shadow-soft focus:outline-none focus:ring-2 focus:ring-brand-500/20"
        >
          <option value="todo">Todo</option>
          <option value="in_progress">In progress</option>
          <option value="blocked">Blocked</option>
          <option value="done">Done</option>
        </select>
        <Badge variant={meta[task.status].badge}>{task.status.replace('_', ' ')}</Badge>
      </div>
    </li>
  );
}

function StatusCard({
  tone,
  label,
  value,
  icon,
}: {
  tone: 'muted' | 'info' | 'success' | 'danger';
  label: string;
  value: number;
  icon: React.ReactNode;
}) {
  const bg =
    tone === 'success'
      ? 'bg-white/[0.10] text-ink-500 ring-white/[0.12]'
      : tone === 'danger'
      ? 'bg-rose-500/[0.12] text-rose-300 ring-rose-100'
      : tone === 'info'
      ? 'bg-brand-50 text-brand-700 ring-brand-100'
      : 'bg-night-900 text-ink-600 ring-white/10';
  return (
    <Card>
      <CardContent className="p-5">
        <div className="flex items-center justify-between">
          <div>
            <div className="text-xs font-medium uppercase tracking-wider text-ink-500">
              {label}
            </div>
            <div className="mt-1 text-2xl font-semibold text-ink-900">{value}</div>
          </div>
          <div className={cn('flex h-10 w-10 items-center justify-center rounded-xl ring-1', bg)}>
            {icon}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
