import { useState } from 'react';
import {
  RotateCcw,
  X,
  AlertTriangle,
  CheckSquare,
  ClipboardList,
  Image as ImageIcon,
  Loader2,
  CopyPlus,
  Sparkles,
} from 'lucide-react';
import { format } from 'date-fns';
import type { ContextSnapshot } from '@/shared/types';
import { Modal } from '@/shared/components/Modal';
import { Drawer } from '@/shared/components/Drawer';
import { Button } from '@/shared/components/Button';
import { Input } from '@/shared/components/Input';
import { Badge } from '@/shared/components/Badge';
import { cn } from '@/shared/utils/cn';

interface RestoreSnapshotDialogProps {
  open: boolean;
  onClose: () => void;
  snapshot: ContextSnapshot | null;
  onConfirm: (snapshot: ContextSnapshot) => void;
  loading?: boolean;
  variant?: 'dialog' | 'drawer';
}

export default function RestoreSnapshotDialog({
  open,
  onClose,
  snapshot,
  onConfirm,
  loading = false,
  variant = 'dialog',
}: RestoreSnapshotDialogProps) {
  if (!snapshot) return null;

  const taskCount = snapshot.taskCount ?? 0;
  const reqCount = snapshot.requirementCount ?? 0;
  const capCount = snapshot.captureCount ?? 0;
  const total = taskCount + reqCount + capCount;

  const title = (
    <div className="flex items-start gap-3">
      <div className="w-11 h-11 rounded-xl bg-accent-sky/[0.15] text-accent-sky flex items-center justify-center shrink-0">
        <RotateCcw className="w-5 h-5" />
      </div>
      <div>
        <h3 className="text-lg font-semibold text-ink-900 leading-tight">
          Restore this snapshot?
        </h3>
        <p className="mt-0.5 text-sm text-ink-500">
          This will overwrite the current project context.
        </p>
      </div>
    </div>
  );

  const body = (
    <div className="space-y-5">
      <div className="rounded-2xl border border-white/10 p-4 bg-surface-soft">
        <div className="flex items-start justify-between gap-3 mb-2">
          <div className="min-w-0 flex-1">
            <h4 className="font-semibold text-ink-900 truncate">
              {snapshot.title}
            </h4>
            {snapshot.description && (
              <p className="mt-1 text-sm text-ink-500 line-clamp-2">
                {snapshot.description}
              </p>
            )}
          </div>
          <Badge variant="muted" size="sm" className="shrink-0">
            {total} items
          </Badge>
        </div>
        <div className="mt-3 text-xs text-ink-600">
          {snapshot.createdAt
            ? `Taken ${format(new Date(snapshot.createdAt), 'MMMM d, yyyy · h:mm a')}`
            : ''}
        </div>
        <div className="grid grid-cols-3 gap-2 mt-4">
          <CountPill icon={<CheckSquare className="w-3.5 h-3.5" />} label="Tasks" value={taskCount} tone="brand" />
          <CountPill icon={<ClipboardList className="w-3.5 h-3.5" />} label="Reqs" value={reqCount} tone="mint" />
          <CountPill icon={<ImageIcon className="w-3.5 h-3.5" />} label="Captures" value={capCount} tone="amber" />
        </div>
      </div>

      <div className="flex gap-3 p-4 rounded-2xl border border-accent-amber/30 bg-accent-amber/10">
        <AlertTriangle className="w-5 h-5 text-accent-amber shrink-0 mt-0.5" />
        <div className="text-sm">
          <p className="font-medium text-ink-900">This action is reversible</p>
          <p className="text-ink-600 mt-0.5">
            A backup of your current project state will be created automatically
            before restoring. You can return to it from the snapshot history.
          </p>
        </div>
      </div>
    </div>
  );

  const footer = (
    <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
      <Button variant="ghost" onClick={onClose} disabled={loading}>
        Cancel
      </Button>
      <Button
        variant="brand"
        onClick={() => onConfirm(snapshot)}
        disabled={loading}
        className="w-full sm:w-auto"
      >
        {loading ? (
          <>
            <Loader2 className="w-4 h-4 mr-2 animate-spin" />
            Restoring...
          </>
        ) : (
          <>
            <RotateCcw className="w-4 h-4 mr-2" />
            Restore Snapshot
          </>
        )}
      </Button>
    </div>
  );

  if (variant === 'drawer') {
    return (
      <Drawer open={open} onClose={onClose} title={undefined} side="right" size="md">
        <div className="p-6 space-y-6">
          <button
            type="button"
            onClick={onClose}
            className="absolute top-4 right-4 w-9 h-9 rounded-xl flex items-center justify-center text-ink-600 hover:text-ink-700 hover:bg-night-900 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
          <div className="pt-1">{title}</div>
          {body}
          {footer}
        </div>
      </Drawer>
    );
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      renderBody={() => (
        <div className="p-6 space-y-6">
          {title}
          {body}
          <div className="pt-2 border-t border-white/10 -mx-6 -mb-6 px-6 py-4">
            {footer}
          </div>
        </div>
      )}
    />
  );
}

function CountPill({
  icon,
  label,
  value,
  tone,
}: {
  icon: React.ReactNode;
  label: string;
  value: number;
  tone: 'brand' | 'mint' | 'amber';
}) {
  const tones = {
    brand: 'bg-brand-50 text-brand-600 border-brand-100',
    mint: 'bg-accent-mint/10 text-accent-mint border-accent-mint/20',
    amber: 'bg-accent-amber/10 text-accent-amber border-accent-amber/20',
  };
  return (
    <div
      className={cn(
        'rounded-xl border px-2.5 sm:px-3 py-2 flex flex-col items-center justify-center text-center',
        tones[tone]
      )}
    >
      <div className="flex items-center gap-1">
        {icon}
        <span className="font-semibold text-base leading-none">{value}</span>
      </div>
      <span className="text-[10px] sm:text-xs mt-0.5 text-ink-500">{label}</span>
    </div>
  );
}

interface CloneProjectDialogProps {
  open: boolean;
  onClose: () => void;
  snapshot: ContextSnapshot | null;
  onConfirm: (snapshot: ContextSnapshot, projectName: string) => void;
  loading?: boolean;
}

export function CloneProjectDialog({
  open,
  onClose,
  snapshot,
  onConfirm,
  loading = false,
}: CloneProjectDialogProps) {
  const [projectName, setProjectName] = useState('');
  const [error, setError] = useState<string | null>(null);

  if (!snapshot) return null;

  const suggestedName = snapshot.title?.endsWith('Snapshot')
    ? snapshot.title.replace(/Snapshot$/, '').trim() + ' (Copy)'
    : `${snapshot.title} (Copy)`;

  const handleSubmit = () => {
    const name = projectName.trim() || suggestedName;
    if (!name) {
      setError('Please enter a project name');
      return;
    }
    onConfirm(snapshot, name);
  };

  const taskCount = snapshot.taskCount ?? 0;
  const reqCount = snapshot.requirementCount ?? 0;
  const capCount = snapshot.captureCount ?? 0;
  const total = taskCount + reqCount + capCount;

  return (
    <Modal
      open={open}
      onClose={onClose}
      renderBody={() => (
        <div className="p-6 space-y-5">
          <div className="flex items-start gap-3">
            <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-accent-violet/20 to-accent-violet/10 text-accent-violet flex items-center justify-center shrink-0">
              <CopyPlus className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-lg font-semibold text-ink-900 leading-tight">
                Clone as New Project
              </h3>
              <p className="mt-0.5 text-sm text-ink-500">
                Project a new project from this snapshot&apos;s context.
              </p>
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label
                htmlFor="clone-name"
                className="text-sm font-medium text-ink-800"
              >
                New project name
              </label>
              {error && (
                <span className="text-xs text-accent-rose">{error}</span>
              )}
            </div>
            <Input
              id="clone-name"
              value={projectName}
              placeholder={suggestedName}
              onChange={(e) => {
                setProjectName(e.target.value);
                if (error) setError(null);
              }}
              className={cn(
                error &&
                  'border-accent-rose/40 focus:border-accent-rose focus:ring-accent-rose/20'
              )}
              autoFocus
            />
            {!projectName && (
              <p className="mt-1 text-xs text-ink-600">
                Will use: <span className="text-ink-600">{suggestedName}</span>
              </p>
            )}
          </div>

          <div className="rounded-2xl border border-white/10 bg-surface-soft p-4">
            <div className="flex items-center justify-between mb-3">
              <span className="text-sm font-medium text-ink-700 flex items-center gap-1.5">
                <Sparkles className="w-4 h-4 text-accent-violet" />
                Content to clone
              </span>
              <Badge variant="muted" size="sm">
                {total} items
              </Badge>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <CountPill icon={<CheckSquare className="w-3.5 h-3.5" />} label="Tasks" value={taskCount} tone="brand" />
              <CountPill icon={<ClipboardList className="w-3.5 h-3.5" />} label="Reqs" value={reqCount} tone="mint" />
              <CountPill icon={<ImageIcon className="w-3.5 h-3.5" />} label="Captures" value={capCount} tone="amber" />
            </div>
          </div>

          <div className="pt-2 flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
            <Button variant="ghost" onClick={onClose} disabled={loading}>
              Cancel
            </Button>
            <Button
              variant="brand"
              onClick={handleSubmit}
              disabled={loading}
              className="w-full sm:w-auto"
            >
              {loading ? (
                <>
                  <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                  Creating project...
                </>
              ) : (
                <>
                  <CopyPlus className="w-4 h-4 mr-2" />
                  Create Project
                </>
              )}
            </Button>
          </div>
        </div>
      )}
    />
  );
}
