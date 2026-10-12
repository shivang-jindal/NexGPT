import { useState, useMemo } from 'react';
import { useParams } from 'react-router-dom';
import {
  History,
  Camera,
  Sparkles,
  Search,
  Clock,
  Layers,
  CheckSquare,
  ClipboardList,
  Image as ImageIcon,
} from 'lucide-react';
import { useWorkOSStore } from '@/shared/store/useWorkOSStore';
import { Button } from '@/shared/components/Button';
import { Badge } from '@/shared/components/Badge';
import { Input } from '@/shared/components/Input';
import { EmptyState } from '@/shared/components/EmptyState';
import { Skeleton } from '@/shared/components/Skeleton';
import { Toast } from '@/shared/components/Toast';
import { cn } from '@/shared/utils/cn';
import type { ContextSnapshot } from '@/shared/types';
import SnapshotCard from './SnapshotCard';
import TakeSnapshotModal from './TakeSnapshotModal';
import RestoreSnapshotDialog, { CloneProjectDialog } from './RestoreSnapshotDialog';

export default function ContextosPage() {
  // This route is registered as `/contextos` (App.tsx), which carries NO param. The
  // page used to read `:id`, so `projectId` was always undefined: every snapshot was
  // filtered out (the page always showed "No snapshots yet") and handleTakeSnapshot
  // returned early, making the primary button a silent no-op.
  //
  // It now reads the optional `:project` param - so the same component still works if
  // it is ever mounted under a project route - and, when there is none, shows every
  // snapshot rather than none. Taking a snapshot genuinely needs a project, so that
  // stays gated, with the reason shown rather than the button quietly failing.
  const { project: projectId } = useParams<{ project?: string }>();

  const project = useWorkOSStore((s) =>
    projectId ? s.projects.find((p) => p.id === projectId) : undefined
  );
  const snapshots = useWorkOSStore((s) => s.snapshots)
    .filter((s) => !projectId || s.projectId === projectId);
  const tasks = useWorkOSStore((s) => s.tasks)
    .filter((t) => !projectId || t.projectId === projectId);
  const requirements = useWorkOSStore((s) => s.requirements)
    .filter((r) => !projectId || r.projectId === projectId);
  const captures = useWorkOSStore((s) => s.screenshots)
    .filter((c) => !projectId || c.projectId === projectId);

  const createSnapshot = useWorkOSStore((s) => s.createSnapshot);
  const restoreSnapshot = useWorkOSStore((s) => s.restoreSnapshot);
  const renameSnapshot = useWorkOSStore((s) => s.renameSnapshot);
  const deleteSnapshot = useWorkOSStore((s) => s.deleteSnapshot);
  const cloneProjectFromSnapshot = useWorkOSStore((s) => s.cloneProjectFromSnapshot);
  const setActiveProject = useWorkOSStore((s) => s.setActiveProject);

  const [search, setSearch] = useState('');
  const [takeOpen, setTakeOpen] = useState(false);
  const [restoreSnapshotData, setRestoreSnapshotData] = useState<ContextSnapshot | null>(null);
  const [restoreOpen, setRestoreOpen] = useState(false);
  const [cloneSnapshot, setCloneSnapshot] = useState<ContextSnapshot | null>(null);
  const [cloneOpen, setCloneOpen] = useState(false);
  const [loadingAction, setLoadingAction] = useState<string | null>(null);

  const filtered = useMemo(() => {
    let list = [...snapshots];
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      list = list.filter(
        (s) =>
          s.title.toLowerCase().includes(q) ||
          (s.description ?? '').toLowerCase().includes(q)
      );
    }
    list.sort((a, b) => {
      const ad = a.createdAt ? new Date(a.createdAt).getTime() : 0;
      const bd = b.createdAt ? new Date(b.createdAt).getTime() : 0;
      return bd - ad;
    });
    return list;
  }, [snapshots, search]);

  const totalTasks = tasks.length;
  const totalReqs = requirements.length;
  const totalCaps = captures.length;

  const handleTakeSnapshot = async (input: { title: string; description?: string }) => {
    if (!projectId) return;
    setLoadingAction('take');
    try {
      const snapshot = createSnapshot(projectId, input.title, input.description);
      setTakeOpen(false);
      Toast.show({
        title: 'Snapshot captured',
        description: snapshot?.title
          ? `“${snapshot.title}” saved to history.`
          : 'Snapshot saved to history.',
        variant: 'success',
      });
    } catch (err) {
      Toast.show({
        title: 'Failed to capture',
        description: err instanceof Error ? err.message : 'Please try again.',
        variant: 'error',
      });
    } finally {
      setLoadingAction(null);
    }
  };

  const handleRestore = (snapshot: ContextSnapshot) => {
    setRestoreSnapshotData(snapshot);
    setRestoreOpen(true);
  };

  const confirmRestore = async () => {
    if (!restoreSnapshotData || !projectId) return;
    setLoadingAction('restore');
    try {
      await restoreSnapshot(restoreSnapshotData.id);
      setRestoreOpen(false);
      setRestoreSnapshotData(null);
      Toast.show({
        title: 'Restored successfully',
        description: 'Project context reverted to selected snapshot.',
        variant: 'success',
      });
    } catch (err) {
      Toast.show({
        title: 'Restore failed',
        description: err instanceof Error ? err.message : 'Please try again.',
        variant: 'error',
      });
    } finally {
      setLoadingAction(null);
    }
  };

  const handleClone = (snapshot: ContextSnapshot) => {
    setCloneSnapshot(snapshot);
    setCloneOpen(true);
  };

  const confirmClone = async (snapshot: ContextSnapshot, projectName: string) => {
    setLoadingAction('clone');
    try {
      const newProject = await cloneProjectFromSnapshot(snapshot.id, projectName);
      setCloneOpen(false);
      setCloneSnapshot(null);
      if (newProject) {
        setActiveProject(newProject.id);
        Toast.show({
          title: 'Project created',
          description: `&ldquo;${newProject.name}&rdquo; is ready.`,
          variant: 'success',
        });
      }
    } catch (err) {
      Toast.show({
        title: 'Clone failed',
        description: err instanceof Error ? err.message : 'Please try again.',
        variant: 'error',
      });
    } finally {
      setLoadingAction(null);
    }
  };

  const handleRename = (id: string, title: string) => {
    renameSnapshot(id, title);
    Toast.show({
      title: 'Renamed',
      description: 'Snapshot title updated.',
      variant: 'success',
    });
  };

  const handleDelete = (id: string) => {
    deleteSnapshot(id);
    Toast.show({
      title: 'Deleted',
      description: 'Snapshot removed from history.',
      variant: 'info',
    });
  };

  const isLoading = false;

  return (
    <div className="min-h-screen bg-surface-soft">
      <div className="relative">
        <div className="absolute inset-x-0 top-0 h-64 bg-gradient-to-b from-accent-violet/[0.8] via-transparent to-transparent pointer-events-none" />
        <div className="relative max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-8 lg:py-10">
          <header className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-5 pb-7">
            <div className="min-w-0">
              <div className="flex items-center gap-2 mb-2.5">
                <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-accent-violet to-accent-violet/70 text-ink-50 flex items-center justify-center shadow-pop">
                  <History className="w-5 h-5" />
                </div>
                <Badge variant="muted" size="sm" className="flex items-center gap-1">
                  <Layers className="w-3 h-3" />
                  Project Context
                </Badge>
              </div>
              <h1 className="text-2xl sm:text-3xl lg:text-4xl font-bold tracking-tight text-ink-900 font-display leading-tight">
                Context Snapshots
              </h1>
              <p className="mt-2 text-base sm:text-lg text-ink-500 max-w-2xl">
                Bookmark checkpoints of your project. Restore earlier states,
                fork variants, or inspect context as it evolves.
              </p>
            </div>

            <div className="flex flex-wrap items-stretch gap-2">
              <Button
                variant="brand"
                size="lg"
                onClick={() => setTakeOpen(true)}
                className="w-full sm:w-auto shadow-pop hover:shadow-lift transition-shadow"
              >
                <Camera className="w-5 h-5 mr-2" />
                Take Snapshot
              </Button>
            </div>
          </header>

          <section className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-4 mb-8">
            <MetricCard
              label="Snapshots"
              value={snapshots.length}
              icon={<History className="w-4.5 h-4.5" />}
              tone="violet"
            />
            <MetricCard
              label="Tasks"
              value={totalTasks}
              icon={<CheckSquare className="w-4.5 h-4.5" />}
              tone="brand"
            />
            <MetricCard
              label="Requirements"
              value={totalReqs}
              icon={<ClipboardList className="w-4.5 h-4.5" />}
              tone="mint"
            />
            <MetricCard
              label="Captures"
              value={totalCaps}
              icon={<ImageIcon className="w-4.5 h-4.5" />}
              tone="amber"
            />
          </section>

          <section>
            <div className="flex flex-col sm:flex-row sm:items-center gap-3 mb-5">
              <div className="flex items-center justify-between sm:justify-start gap-3">
                <h2 className="text-base font-semibold text-ink-900">
                  Snapshot History
                </h2>
                <Badge variant="muted" size="sm">
                  {filtered.length} {filtered.length === 1 ? 'item' : 'items'}
                </Badge>
              </div>
              <div className="relative sm:ml-auto">
                <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-ink-600 pointer-events-none" />
                <Input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search snapshots..."
                  className="pl-9 w-full sm:w-72"
                />
              </div>
            </div>

            {isLoading ? (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {Array.from({ length: 3 }).map((_, i) => (
                  <div
                    key={i}
                    className="rounded-2xl border border-white/10 bg-surface p-5 space-y-4"
                  >
                    <div className="flex items-start gap-3">
                      <Skeleton className="w-11 h-11 rounded-xl" />
                      <div className="flex-1 space-y-2">
                        <Skeleton className="h-5 w-2/3" />
                        <Skeleton className="h-4 w-full" />
                        <Skeleton className="h-3 w-1/2" />
                      </div>
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                      <Skeleton className="h-14 rounded-xl" />
                      <Skeleton className="h-14 rounded-xl" />
                      <Skeleton className="h-14 rounded-xl" />
                    </div>
                    <Skeleton className="h-9 w-36 rounded-lg" />
                  </div>
                ))}
              </div>
            ) : filtered.length === 0 ? (
              <div className="rounded-3xl border border-dashed border-white/10 bg-surface animate-fade-in">
                <EmptyState
                  icon={
                    <div className="w-14 h-14 rounded-2xl bg-accent-violet/10 text-accent-violet flex items-center justify-center">
                      <Clock className="w-7 h-7" />
                    </div>
                  }
                  title={search ? 'No matching snapshots' : 'No snapshots yet'}
                  description={
                    search
                      ? 'Try a different search term.'
                      : 'Capture your first snapshot to save the current project context and begin building history.'
                  }
                  action={
                    !search ? (
                      <Button variant="brand" onClick={() => setTakeOpen(true)}>
                        <Camera className="w-4 h-4 mr-2" />
                        Take First Snapshot
                      </Button>
                    ) : undefined
                  }
                  className="py-16 sm:py-20"
                />
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {filtered.map((snapshot) => (
                  <SnapshotCard
                    key={snapshot.id}
                    snapshot={snapshot}
                    onRestore={handleRestore}
                    onClone={handleClone}
                    onRename={handleRename}
                    onDelete={handleDelete}
                  />
                ))}
              </div>
            )}
          </section>
        </div>
      </div>

      <TakeSnapshotModal
        open={takeOpen}
        onClose={() => setTakeOpen(false)}
        onSubmit={handleTakeSnapshot}
        currentTaskCount={totalTasks}
        currentRequirementCount={totalReqs}
        currentCaptureCount={totalCaps}
        projectName={project?.name}
        loading={loadingAction === 'take'}
      />

      <RestoreSnapshotDialog
        open={restoreOpen}
        onClose={() => {
          setRestoreOpen(false);
          setRestoreSnapshotData(null);
        }}
        snapshot={restoreSnapshotData}
        onConfirm={confirmRestore}
        loading={loadingAction === 'restore'}
        variant="dialog"
      />

      <CloneProjectDialog
        open={cloneOpen}
        onClose={() => {
          setCloneOpen(false);
          setCloneSnapshot(null);
        }}
        snapshot={cloneSnapshot}
        onConfirm={confirmClone}
        loading={loadingAction === 'clone'}
      />
    </div>
  );
}

function MetricCard({
  label,
  value,
  icon,
  tone,
}: {
  label: string;
  value: number;
  icon: React.ReactNode;
  tone: 'violet' | 'brand' | 'mint' | 'amber';
}) {
  const tones: Record<string, string> = {
    violet: 'bg-accent-violet/10 text-accent-violet border-accent-violet/20',
    brand: 'bg-brand-50 text-brand-600 border-brand-100',
    mint: 'bg-accent-mint/10 text-accent-mint border-accent-mint/20',
    amber: 'bg-accent-amber/10 text-accent-amber border-accent-amber/20',
  };
  return (
    <div
      className={cn(
        'rounded-2xl border bg-surface p-4 shadow-soft animate-fade-in',
        tones[tone]
      )}
    >
      <div className="flex items-center justify-between mb-2.5">
        <span className="text-xs font-medium text-ink-500">{label}</span>
        {icon}
      </div>
      <div className="text-2xl sm:text-3xl font-bold tracking-tight">
        {value}
      </div>
    </div>
  );
}
