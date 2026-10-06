import { useState, useRef } from 'react';
import {
  Calendar as CalendarIcon,
  Layers,
  CheckSquare,
  ClipboardList,
  Image as ImageIcon,
  RotateCcw,
  CopyPlus,
  Pencil,
  Trash2,
  Check,
  X,
  MoreHorizontal,
} from 'lucide-react';
import { format } from 'date-fns';
import type { ContextSnapshot } from '@/shared/types';
import { Card } from '@/shared/components/Card';
import { Button } from '@/shared/components/Button';
import { Badge } from '@/shared/components/Badge';
import { Input } from '@/shared/components/Input';
import { cn } from '@/shared/utils/cn';
import type { SnapshotCardSize } from './types';

interface SnapshotCardProps {
  snapshot: ContextSnapshot;
  size?: SnapshotCardSize;
  onRestore?: (snapshot: ContextSnapshot) => void;
  onClone?: (snapshot: ContextSnapshot) => void;
  onRename?: (id: string, title: string) => void;
  onDelete?: (id: string) => void;
  className?: string;
}

export default function SnapshotCard({
  snapshot,
  size = 'md',
  onRestore,
  onClone,
  onRename,
  onDelete,
  className,
}: SnapshotCardProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [renameValue, setRenameValue] = useState(snapshot.title);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  const taskCount = snapshot.taskCount ?? 0;
  const reqCount = snapshot.requirementCount ?? 0;
  const capCount = snapshot.captureCount ?? 0;
  const totalCount = taskCount + reqCount + capCount;

  const handleRenameSave = () => {
    const trimmed = renameValue.trim();
    if (trimmed && trimmed !== snapshot.title) {
      onRename?.(snapshot.id, trimmed);
    } else {
      setRenameValue(snapshot.title);
    }
    setRenaming(false);
  };

  const handleRenameCancel = () => {
    setRenameValue(snapshot.title);
    setRenaming(false);
  };

  if (size === 'sm') {
    return (
      <Card
        className={cn(
          'p-3 sm:p-4 flex flex-col gap-2.5 transition-all duration-200 hover:shadow-card animate-fade-in',
          className
        )}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-accent-violet/[0.15] text-accent-violet flex items-center justify-center shrink-0">
              <Layers className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <p className="font-medium text-ink-900 text-sm truncate">
                {snapshot.title}
              </p>
              <p className="text-[11px] text-ink-600">
                {snapshot.createdAt
                  ? format(new Date(snapshot.createdAt), 'MMM d, yyyy')
                  : ''}
              </p>
            </div>
          </div>
          <Badge variant="muted" size="sm">
            {totalCount} items
          </Badge>
        </div>
      </Card>
    );
  }

  return (
    <Card
      className={cn(
        'p-4 sm:p-5 flex flex-col gap-4 transition-all duration-200 hover:shadow-card animate-fade-in',
        className
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0 flex-1">
          <div
            className={cn(
              'w-11 h-11 rounded-xl flex items-center justify-center shrink-0',
              'bg-gradient-to-br from-accent-violet/20 to-accent-violet/10 text-accent-violet'
            )}
          >
            <Layers className="w-5 h-5" />
          </div>
          <div className="min-w-0 flex-1">
            {renaming ? (
              <div className="flex flex-col gap-2">
                <Input
                  value={renameValue}
                  onChange={(e) => setRenameValue(e.target.value)}
                  autoFocus
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleRenameSave();
                    if (e.key === 'Escape') handleRenameCancel();
                  }}
                  className="h-9"
                />
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    onClick={handleRenameSave}
                  >
                    <Check className="w-3.5 h-3.5 mr-1" />
                    Save
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={handleRenameCancel}
                  >
                    <X className="w-3.5 h-3.5 mr-1" />
                    Cancel
                  </Button>
                </div>
              </div>
            ) : (
              <>
                <h3 className="font-semibold text-ink-900 text-base leading-snug truncate">
                  {snapshot.title}
                </h3>
                {snapshot.description && (
                  <p className="mt-1 text-sm text-ink-500 line-clamp-2">
                    {snapshot.description}
                  </p>
                )}
                <div className="mt-2 flex items-center gap-1.5 flex-wrap text-xs text-ink-600">
                  <CalendarIcon className="w-3.5 h-3.5" />
                  <span>
                    {snapshot.createdAt
                      ? format(new Date(snapshot.createdAt), 'MMMM d, yyyy · h:mm a')
                      : ''}
                  </span>
                </div>
              </>
            )}
          </div>
        </div>

        {!renaming && (
          <div className="relative shrink-0" ref={menuRef}>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => setMenuOpen((v) => !v)}
            >
              <MoreHorizontal className="w-4 h-4" />
            </Button>
            {menuOpen && (
              <>
                <div
                  className="fixed inset-0 z-10"
                  onClick={() => setMenuOpen(false)}
                />
                <div className="absolute right-0 top-full mt-1 w-52 rounded-xl shadow-pop bg-surface border border-white/10 py-1.5 z-20 animate-fade-in">
                  <ActionItem
                    icon={<RotateCcw className="w-4 h-4" />}
                    label="Restore"
                    onClick={() => {
                      setMenuOpen(false);
                      onRestore?.(snapshot);
                    }}
                  />
                  <ActionItem
                    icon={<CopyPlus className="w-4 h-4" />}
                    label="Clone as New Project"
                    onClick={() => {
                      setMenuOpen(false);
                      onClone?.(snapshot);
                    }}
                  />
                  <div className="h-px bg-night-800 my-1" />
                  <ActionItem
                    icon={<Pencil className="w-4 h-4" />}
                    label="Rename"
                    onClick={() => {
                      setMenuOpen(false);
                      setRenaming(true);
                    }}
                  />
                  <ActionItem
                    icon={<Trash2 className="w-4 h-4" />}
                    label="Delete"
                    danger
                    onClick={() => {
                      setMenuOpen(false);
                      setConfirmDelete(true);
                    }}
                  />
                </div>
              </>
            )}
          </div>
        )}
      </div>

      <div className="grid grid-cols-3 gap-2 sm:gap-3">
        <SizeBadge
          icon={<CheckSquare className="w-3.5 h-3.5" />}
          label="Tasks"
          value={taskCount}
          tone="brand"
        />
        <SizeBadge
          icon={<ClipboardList className="w-3.5 h-3.5" />}
          label="Reqs"
          value={reqCount}
          tone="mint"
        />
        <SizeBadge
          icon={<ImageIcon className="w-3.5 h-3.5" />}
          label="Captures"
          value={capCount}
          tone="amber"
        />
      </div>

      {!renaming && (
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <Button
            size="sm"
            variant="surface"
            onClick={() => onRestore?.(snapshot)}
          >
            <RotateCcw className="w-4 h-4 mr-1.5" />
            Restore
          </Button>
          <Button
            size="sm"
            variant="surface"
            onClick={() => onClone?.(snapshot)}
          >
            <CopyPlus className="w-4 h-4 mr-1.5" />
            Clone
          </Button>
          <div className="hidden sm:flex sm:ml-auto items-center gap-1.5">
            <Button
              size="sm"
              variant="ghost"
              onClick={() => setRenaming(true)}
            >
              <Pencil className="w-4 h-4" />
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => setConfirmDelete(true)}
            >
              <Trash2 className="w-4 h-4" />
            </Button>
          </div>
        </div>
      )}

      <DeleteConfirm
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        title={snapshot.title}
        onConfirm={() => {
          onDelete?.(snapshot.id);
          setConfirmDelete(false);
        }}
      />
    </Card>
  );
}

function SizeBadge({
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
        <span className="font-semibold text-lg leading-none">{value}</span>
      </div>
      <span className="text-[10px] sm:text-xs mt-0.5 text-ink-500">{label}</span>
    </div>
  );
}

function ActionItem({
  icon,
  label,
  onClick,
  danger,
}: {
  icon: React.ReactNode;
  label: string;
  onClick: () => void;
  danger?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'w-full flex items-center gap-2.5 px-3 py-2 text-sm text-left rounded-lg mx-1 w-[calc(100%-8px)] transition-colors',
        danger
          ? 'text-accent-rose hover:bg-accent-rose/10'
          : 'text-ink-700 hover:bg-night-900'
      )}
    >
      {icon}
      {label}
    </button>
  );
}

function DeleteConfirm({
  open,
  onClose,
  title,
  onConfirm,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  onConfirm: () => void;
}) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 animate-fade-in">
      <div
        className="absolute inset-0 bg-ink-950/40 backdrop-blur-sm"
        onClick={onClose}
      />
      <div className="relative w-full max-w-md rounded-2xl bg-surface shadow-pop border border-white/10 p-6 animate-slide-up">
        <h3 className="text-lg font-semibold text-ink-900">
          Delete snapshot?
        </h3>
        <p className="mt-1.5 text-sm text-ink-500">
          &ldquo;{title}&rdquo; will be permanently removed. This cannot be
          undone.
        </p>
        <div className="mt-6 flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="danger" onClick={onConfirm}>
            Delete
          </Button>
        </div>
      </div>
    </div>
  );
}
