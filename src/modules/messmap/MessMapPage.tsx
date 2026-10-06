import * as React from 'react';
import {
  Wand2,
  ListTodo,
  ShieldAlert,
  Clock,
  AlertTriangle,
  Upload,
  Type,
  Plus,
  FolderKanban,
  Check,
  Inbox,
} from 'lucide-react';
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
  Badge,
  Button,
  Textarea,
  SkeletonCard,
  EmptyState,
  useWorkOSStore,
  AIFacade,
  cn,
  formatDueDate,
} from '../../shared';
import type {
  Capture,
  Task,
  Requirement,
  Deadline,
  Blocker,
  EntityType,
} from '../../shared/types';
import { useImageFiles } from './hooks/useImageFiles';
import { CaptureInputDropzone } from './CaptureInputDropzone';
import { AIMetaDrawer } from './AIMetaDrawer';
import { CaptureList } from './CaptureList';

export const MessMapPage: React.FC = () => {
  const {
    addCapture,
    projects,
    currentProjectId,
    setCurrentProjectId,
    addCaptureItemsToProject,
    pushToast,
  } = useWorkOSStore();

  const [text, setText] = React.useState('');
  const images = useImageFiles();
  const [loading, setLoading] = React.useState(false);
  const [result, setResult] = React.useState<Capture | null>(null);
  const [importToProject, setImportToProject] = React.useState(true);
  const [targetProjectId, setTargetProjectId] = React.useState<string>(currentProjectId || 'new');
  const [isNewProject, setIsNewProject] = React.useState(false);
  const [drawer, setDrawer] = React.useState<{
    open: boolean;
    entity: any;
    type: EntityType;
  }>({ open: false, entity: null, type: 'Task' });

  React.useEffect(() => {
    setTargetProjectId(currentProjectId || 'new');
  }, [currentProjectId]);

  const submit = async () => {
    const trimmed = text.trim();
    if (!trimmed && images.isEmpty) {
      pushToast('Paste text or upload images to capture', 'error');
      return;
    }
    setLoading(true);
    setResult(null);
    try {
      const extracted = await AIFacade.extractFromText(
        trimmed,
        images.images.map((i) => i.url),
      );
      const projectId = importToProject && !isNewProject ? targetProjectId : undefined;
      const capture = addCapture({
        ...extracted,
        projectId,
      });
      setResult(capture);
      if (importToProject && projectId) {
        addCaptureItemsToProject(capture.id, projectId);
      }
      pushToast(
        `Extracted ${capture.tasks.length + capture.requirements.length + capture.deadlines.length + capture.blockers.length} items`,
        'success',
      );
    } catch (err) {
      pushToast('Extraction failed. Please try again.', 'error');
    } finally {
      setLoading(false);
    }
  };

  const openAIMeta = (entity: any, type: EntityType) => {
    setDrawer({ open: true, entity, type });
  };

  return (
    <div className="mx-auto w-full max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
      <header className="mb-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <div className="inline-flex items-center gap-1.5 rounded-full bg-brand-50 px-3 py-1 text-xs font-semibold text-brand-700 border border-brand-100">
              <Wand2 className="h-3.5 w-3.5" />
              MessMap · Capture & Extract
            </div>
            <h1 className="mt-3 text-2xl font-bold tracking-tight text-ink-900 sm:text-3xl">
              Extract structure from anything
            </h1>
            <p className="mt-1 text-sm text-ink-500">
              Paste notes, upload screenshots — AI parses them into tasks, requirements, deadlines, and blockers.
            </p>
          </div>
        </div>
      </header>

      <section className="grid grid-cols-1 gap-4 lg:grid-cols-[1fr_auto_1fr]">
        <Card className="overflow-hidden">
          <CardHeader>
            <div className="flex items-center gap-2">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-white/[0.10] text-ink-500 border border-white/[0.12]">
                <Upload className="h-4 w-4" />
              </div>
              <div>
                <CardTitle className="!text-sm">Upload screenshots</CardTitle>
                <CardDescription>Whiteboard, tickets, or notes — we'll OCR & parse</CardDescription>
              </div>
            </div>
          </CardHeader>
          <CardContent>
            <CaptureInputDropzone value={images} />
          </CardContent>
        </Card>

        <div className="flex flex-col items-center justify-center gap-2 py-4 lg:py-0">
          <div className="hidden lg:block h-px w-20 bg-gradient-to-r from-transparent via-ink-200 to-transparent" />
          <Button
            size="lg"
            loading={loading}
            onClick={submit}
            leftIcon={<Wand2 className="h-4 w-4" />}
            className="shadow-pop w-full lg:w-auto"
          >
            {loading ? 'Extracting…' : 'Extract Structure'}
          </Button>
          <div className="hidden lg:block h-px w-20 bg-gradient-to-r from-transparent via-ink-200 to-transparent" />
        </div>

        <Card className="overflow-hidden">
          <CardHeader>
            <div className="flex items-center gap-2">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand-50 text-brand-700 border border-brand-200">
                <Type className="h-4 w-4" />
              </div>
              <div>
                <CardTitle className="!text-sm">Paste text</CardTitle>
                <CardDescription>Slack thread, email, doc snippet, raw notes</CardDescription>
              </div>
            </div>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            <Textarea
              rows={10}
              placeholder={`Paste text here…\n\nExample:\n- Todo: Wire onboarding flow by Nov 3\n- Must: All pages pass WCAG AA\n- Blocked by design system not ready`}
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
            {(text.trim().length > 0 || !images.isEmpty) && (
              <div className="rounded-xl border border-white/10 bg-surface-soft/60 p-3">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-ink-500">
                  Source block summary
                </div>
                <p className="mt-1 line-clamp-2 text-sm text-ink-700">
                  {text.trim().slice(0, 160) ||
                    (images.count
                      ? `${images.count} image${images.count > 1 ? 's' : ''} uploaded`
                      : 'No input yet.')}
                </p>
              </div>
            )}
          </CardContent>
        </Card>
      </section>

      {(loading || result) && (
        <section className="mt-8 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-lg font-semibold text-ink-900 flex items-center gap-2">
              <Check className="h-5 w-5 text-ink-500" />
              Extracted results
            </h2>
            <div className="flex flex-wrap items-center gap-2">
              <label className="inline-flex items-center gap-2 rounded-xl border border-white/10 bg-surface px-3 py-2 cursor-pointer shadow-soft hover:bg-night-900">
                <input
                  type="checkbox"
                  checked={importToProject}
                  onChange={(e) => setImportToProject(e.target.checked)}
                  className="h-4 w-4 rounded border-white/[0.14] text-brand-600 focus:ring-brand-500/40"
                />
                <span className="text-sm font-medium text-ink-800">
                  Import to project
                </span>
              </label>
              {importToProject && (
                <div className="flex items-center gap-2 rounded-xl border border-white/10 bg-surface px-2 py-1 shadow-soft">
                  <FolderKanban className="h-4 w-4 text-ink-500 ml-1" />
                  <select
                    value={isNewProject ? 'new' : targetProjectId}
                    onChange={(e) => {
                      if (e.target.value === 'new') {
                        setIsNewProject(true);
                      } else {
                        setIsNewProject(false);
                        setTargetProjectId(e.target.value);
                      }
                    }}
                    className="bg-transparent text-sm font-medium text-ink-800 outline-none py-1.5 pr-2"
                  >
                    {projects.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                    <option value="new">+ New project</option>
                  </select>
                </div>
              )}
            </div>
          </div>

          {loading ? (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <SkeletonCard rows={3} />
              <SkeletonCard rows={3} />
            </div>
          ) : result ? (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <SectionCard icon={ListTodo} title="Tasks" accent="brand" count={result.tasks.length}>
                {result.tasks.length === 0 ? (
                  <EmptyHint icon={<ListTodo className="h-4 w-4" />} label="No tasks found" />
                ) : (
                  <div className="space-y-2">
                    {result.tasks.map((t) => (
                      <TaskRow key={t.id} task={t} onBadge={() => openAIMeta(t, 'Task')} />
                    ))}
                  </div>
                )}
              </SectionCard>

              <SectionCard icon={ShieldAlert} title="Requirements" accent="violet" count={result.requirements.length}>
                {result.requirements.length === 0 ? (
                  <EmptyHint icon={<ShieldAlert className="h-4 w-4" />} label="No requirements found" />
                ) : (
                  <div className="space-y-2">
                    {result.requirements.map((r) => (
                      <RequirementRow key={r.id} req={r} onBadge={() => openAIMeta(r, 'Requirement')} />
                    ))}
                  </div>
                )}
              </SectionCard>

              <SectionCard icon={Clock} title="Deadlines" accent="amber" count={result.deadlines.length}>
                {result.deadlines.length === 0 ? (
                  <EmptyHint icon={<Clock className="h-4 w-4" />} label="No deadlines found" />
                ) : (
                  <div className="space-y-2">
                    {result.deadlines.map((d) => (
                      <DeadlineRow key={d.id} d={d} onBadge={() => openAIMeta(d, 'Deadline')} />
                    ))}
                  </div>
                )}
              </SectionCard>

              <SectionCard icon={AlertTriangle} title="Blockers" accent="rose" count={result.blockers.length}>
                {result.blockers.length === 0 ? (
                  <EmptyHint icon={<AlertTriangle className="h-4 w-4" />} label="No blockers found" />
                ) : (
                  <div className="space-y-2">
                    {result.blockers.map((b) => (
                      <BlockerRow key={b.id} b={b} onBadge={() => openAIMeta(b, 'Blocker')} />
                    ))}
                  </div>
                )}
              </SectionCard>
            </div>
          ) : null}
        </section>
      )}

      <section className="mt-10">
        <h2 className="mb-4 text-lg font-semibold text-ink-900 flex items-center gap-2">
          <Inbox className="h-5 w-5 text-ink-500" />
          Recent captures
        </h2>
        <CaptureList />
      </section>

      <AIMetaDrawer
        open={drawer.open}
        onClose={() => setDrawer((d) => ({ ...d, open: false }))}
        entity={drawer.entity}
        entityType={drawer.type}
      />
    </div>
  );
};

const accentMap: Record<string, { bg: string; border: string; text: string; badge: string }> = {
  brand: { bg: 'bg-brand-50', border: 'border-brand-200', text: 'text-brand-700', badge: 'text-brand-700 bg-brand-50 border-brand-200' },
  violet: { bg: 'bg-white/[0.10]', border: 'border-white/[0.12]', text: 'text-ink-500', badge: 'text-ink-500 bg-white/[0.10] border-white/[0.12]' },
  amber: { bg: 'bg-white/[0.08]', border: 'border-white/[0.12]', text: 'text-ink-700', badge: 'text-ink-700 bg-white/[0.08] border-white/[0.12]' },
  rose: { bg: 'bg-rose-500/[0.12]', border: 'border-rose-500/30', text: 'text-rose-300', badge: 'text-rose-300 bg-rose-500/[0.12] border-rose-500/30' },
};

const SectionCard: React.FC<{
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  accent: 'brand' | 'violet' | 'amber' | 'rose';
  count: number;
  children: React.ReactNode;
}> = ({ icon: Icon, title, accent, count, children }) => {
  const a = accentMap[accent];
  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <div className={cn('flex h-8 w-8 items-center justify-center rounded-lg border', a.bg, a.border, a.text)}>
              <Icon className="h-4 w-4" />
            </div>
            <div>
              <CardTitle className="!text-sm">{title}</CardTitle>
              <CardDescription>{count} extracted</CardDescription>
            </div>
          </div>
          <Badge variant="outline" size="sm">{count}</Badge>
        </div>
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  );
};

const BaseRow: React.FC<{
  title: string;
  right?: React.ReactNode;
  children?: React.ReactNode;
  onClickBadge?: () => void;
  status?: any;
}> = ({ title, right, children, onClickBadge, status }) => (
  <div className="flex items-start gap-3 rounded-xl border border-white/10 bg-surface p-3">
    <div className="flex-1 min-w-0">
      <div className="flex items-center gap-2 flex-wrap">
        <p className="text-sm font-medium text-ink-900 truncate">{title}</p>
        {children}
      </div>
    </div>
    <div className="flex shrink-0 items-center gap-2">
      <Badge
        aiStatus={status}
        size="sm"
        onClick={onClickBadge}
        className="cursor-pointer"
      >
        {String(status || 'INFERRED')}
      </Badge>
      {right}
    </div>
  </div>
);

const TaskRow: React.FC<{ task: Task; onBadge: () => void }> = ({ task, onBadge }) => (
  <BaseRow
    title={task.title}
    onClickBadge={onBadge}
    status={task.aiStatus}
    right={task.dueDate ? (
      <Badge variant="outline" size="sm">{formatDueDate(task.dueDate)}</Badge>
    ) : undefined}
  />
);

const RequirementRow: React.FC<{ req: Requirement; onBadge: () => void }> = ({ req, onBadge }) => {
  const critPill =
    req.criticality === 'must'
      ? 'criticality-must'
      : req.criticality === 'should'
      ? 'criticality-should'
      : 'criticality-could';
  return (
    <BaseRow title={req.title} onClickBadge={onBadge} status={req.aiStatus}>
      <Badge variant={critPill as any} size="sm">
        {req.criticality}
      </Badge>
      <Badge aiStatus={req.aiStatus} size="sm">
        AI
      </Badge>
    </BaseRow>
  );
};

const DeadlineRow: React.FC<{ d: Deadline; onBadge: () => void }> = ({ d, onBadge }) => (
  <BaseRow
    title={d.title}
    onClickBadge={onBadge}
    status={d.aiStatus}
    right={
      <Badge
        variant={
          d.status === 'overdue' ? 'severity-critical' : d.status === 'met' ? 'severity-low' : 'severity-medium'
        }
        size="sm"
      >
        {d.date} · {d.status}
      </Badge>
    }
  />
);

const BlockerRow: React.FC<{ b: Blocker; onBadge: () => void }> = ({ b, onBadge }) => (
  <BaseRow
    title={b.title}
    onClickBadge={onBadge}
    status={b.aiStatus}
    right={
      <Badge variant={b.resolved ? 'severity-low' : 'severity-critical'} size="sm">
        {b.resolved ? 'Resolved' : 'Blocked'}
      </Badge>
    }
  />
);

const EmptyHint: React.FC<{ icon: React.ReactNode; label: string }> = ({ icon, label }) => (
  <div className="flex items-center gap-2 rounded-xl border border-dashed border-white/10 bg-surface-soft px-4 py-3 text-sm text-ink-500">
    <span className="text-ink-600">{icon}</span>
    {label}
    <Plus className="ml-auto h-3.5 w-3.5" />
  </div>
);
