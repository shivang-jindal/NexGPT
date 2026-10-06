import { useState, useRef, useEffect } from 'react';
import {
  Image as ImageIcon,
  Pencil,
  Trash2,
  Send,
  Share2,
  Download,
  MoreHorizontal,
  Check,
  X,
  Sparkles,
  FileJson,
  FileSpreadsheet,
  Map as MapIcon,
  ListTodo,
} from 'lucide-react';
import type { ScreenshotCard } from '@/shared/types';
import { Card } from '@/shared/components/Card';
import { Button } from '@/shared/components/Button';
import { Badge } from '@/shared/components/Badge';
import { Input } from '@/shared/components/Input';
import { Modal } from '@/shared/components/Modal';
import { Toast } from '@/shared/components/Toast';
import { cn } from '@/shared/utils/cn';
import { exportCSV, exportJSON } from './utils/export';

interface SnapCardProps {
  card: ScreenshotCard;
  view?: 'grid' | 'list';
  onUpdate?: (id: string, updates: Partial<ScreenshotCard>) => void;
  onDelete?: (id: string) => void;
  onAddTask?: (card: ScreenshotCard) => void;
  className?: string;
}

export default function SnapCard({
  card,
  view = 'grid',
  onUpdate,
  onDelete,
  onAddTask,
  className,
}: SnapCardProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [editTitle, setEditTitle] = useState(card.title ?? '');
  const [editBody, setEditBody] = useState(card.body ?? '');
  const [editTags, setEditTags] = useState((card.tags ?? []).join(', '));
  const [deleteConfirm, setDeleteConfirm] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const exportRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleClick(e: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
      if (exportRef.current && !exportRef.current.contains(e.target as Node)) {
        setExportOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClick);
    return () => document.removeEventListener('mousedown', handleClick);
  }, []);

  const handleSaveEdit = () => {
    if (onUpdate) {
      onUpdate(card.id, {
        title: editTitle.trim(),
        body: editBody.trim(),
        tags: editTags
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean),
      });
    }
    setEditing(false);
  };

  const handleCancelEdit = () => {
    setEditTitle(card.title ?? '');
    setEditBody(card.body ?? '');
    setEditTags((card.tags ?? []).join(', '));
    setEditing(false);
  };

  const handleDelete = () => {
    if (onDelete) onDelete(card.id);
    setDeleteConfirm(false);
  };

  const handleSendToTasks = () => {
    if (onAddTask) {
      onAddTask(card);
      Toast.show({
        title: 'Sent to Tasks',
        description: 'Screenshot added as a task.',
        variant: 'success',
      });
    }
    setMenuOpen(false);
  };

  const handleSendToMessmap = () => {
    Toast.show({
      title: 'Sent to MESSMAP',
      description: 'Screenshot queued for mapping.',
      variant: 'info',
    });
    setMenuOpen(false);
  };

  const handleExportCSV = () => {
    exportCSV([card]);
    setExportOpen(false);
    setMenuOpen(false);
  };

  const handleExportJSON = () => {
    exportJSON([card]);
    setExportOpen(false);
    setMenuOpen(false);
  };

  const TagChips = () => (
    <div className="flex flex-wrap gap-1.5">
      {(card.tags ?? []).slice(0, 4).map((tag, idx) => (
        <Badge key={idx} variant="soft" size="sm">
          {tag}
        </Badge>
      ))}
      {(card.tags ?? []).length > 4 && (
        <Badge variant="muted" size="sm">
          +{(card.tags ?? []).length - 4}
        </Badge>
      )}
    </div>
  );

  if (view === 'list') {
    return (
      <Card
        className={cn(
          'flex flex-col sm:flex-row gap-4 p-4 transition-all duration-200 hover:shadow-card animate-fade-in',
          className
        )}
      >
        <div className="relative w-full sm:w-40 h-32 sm:h-auto sm:aspect-video shrink-0 rounded-xl overflow-hidden bg-surface-muted">
          {card.imageUrl ? (
            <img
              src={card.imageUrl}
              alt={card.title ?? 'screenshot'}
              className="w-full h-full object-cover"
            />
          ) : (
            <div className="w-full h-full flex items-center justify-center text-ink-600">
              <ImageIcon className="w-8 h-8" />
            </div>
          )}
          {card.aiGenerated && (
            <div className="absolute top-2 left-2">
              <Badge
                variant="brand"
                size="sm"
                className="flex items-center gap-1"
              >
                <Sparkles className="w-3 h-3" />
                AI
              </Badge>
            </div>
          )}
        </div>

        <div className="flex-1 min-w-0 flex flex-col gap-3">
          {editing ? (
            <div className="space-y-2">
              <Input
                value={editTitle}
                onChange={(e) => setEditTitle(e.target.value)}
                placeholder="Title"
                autoFocus
              />
              <textarea
                value={editBody}
                onChange={(e) => setEditBody(e.target.value)}
                placeholder="Description"
                rows={2}
                className={cn(
                  'w-full rounded-lg border border-white/10 bg-surface px-3 py-2 text-sm',
                  'focus:outline-none focus:ring-2 focus:ring-brand-200 focus:border-brand-400',
                  'placeholder:text-ink-600 resize-none'
                )}
              />
              <Input
                value={editTags}
                onChange={(e) => setEditTags(e.target.value)}
                placeholder="Tags, comma separated"
              />
              <div className="flex gap-2">
                <Button size="sm" onClick={handleSaveEdit}>
                  <Check className="w-4 h-4 mr-1" />
                  Save
                </Button>
                <Button size="sm" variant="ghost" onClick={handleCancelEdit}>
                  <X className="w-4 h-4 mr-1" />
                  Cancel
                </Button>
              </div>
            </div>
          ) : (
            <>
              <div>
                <h3 className="font-semibold text-ink-900 text-base leading-snug">
                  {card.title ?? 'Untitled'}
                </h3>
                {card.body && (
                  <p className="mt-1 text-sm text-ink-600 line-clamp-2">
                    {card.body}
                  </p>
                )}
              </div>
              <TagChips />
              <div className="flex items-center justify-between pt-1">
                <span className="text-xs text-ink-600">
                  {card.createdAt
                    ? new Date(card.createdAt).toLocaleDateString()
                    : ''}
                </span>
                <div className="flex items-center gap-1" ref={menuRef}>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => setEditing(true)}
                  >
                    <Pencil className="w-4 h-4" />
                  </Button>
                  <div className="relative">
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => setMenuOpen((v) => !v)}
                    >
                      <MoreHorizontal className="w-4 h-4" />
                    </Button>
                    {menuOpen && (
                      <div className="absolute right-0 top-full mt-1 w-56 rounded-xl shadow-pop bg-surface border border-white/10 py-1.5 z-20 animate-fade-in">
                        <ActionItem
                          icon={<ListTodo className="w-4 h-4" />}
                          label="Send to Tasks"
                          onClick={handleSendToTasks}
                        />
                        <ActionItem
                          icon={<MapIcon className="w-4 h-4" />}
                          label="Send to MESSMAP"
                          onClick={handleSendToMessmap}
                        />
                        <div className="h-px bg-night-800 my-1" />
                        <div className="relative" ref={exportRef}>
                          <ActionItem
                            icon={<Download className="w-4 h-4" />}
                            label="Export"
                            trailing
                            onClick={() => setExportOpen((v) => !v)}
                          />
                          {exportOpen && (
                            <div className="absolute left-full top-0 ml-1 w-44 rounded-xl shadow-pop bg-surface border border-white/10 py-1.5 z-30 animate-fade-in">
                              <ActionItem
                                icon={
                                  <FileSpreadsheet className="w-4 h-4" />
                                }
                                label="Export CSV"
                                onClick={handleExportCSV}
                              />
                              <ActionItem
                                icon={<FileJson className="w-4 h-4" />}
                                label="Export JSON"
                                onClick={handleExportJSON}
                              />
                            </div>
                          )}
                        </div>
                        <div className="h-px bg-night-800 my-1" />
                        <ActionItem
                          icon={<Trash2 className="w-4 h-4" />}
                          label="Delete"
                          danger
                          onClick={() => setDeleteConfirm(true)}
                        />
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </>
          )}
        </div>

        <Modal
          open={deleteConfirm}
          onClose={() => setDeleteConfirm(false)}
          title="Delete Screenshot?"
          description="This action cannot be undone. The screenshot and its extracted data will be permanently removed."
          confirmText="Delete"
          cancelText="Cancel"
          variant="danger"
          onConfirm={handleDelete}
        />
      </Card>
    );
  }

  return (
    <Card
      className={cn(
        'group flex flex-col overflow-hidden transition-all duration-200 hover:shadow-card animate-fade-in',
        className
      )}
    >
      <div className="relative aspect-video w-full bg-surface-muted overflow-hidden">
        {card.imageUrl ? (
          <img
            src={card.imageUrl}
            alt={card.title ?? 'screenshot'}
            className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
          />
        ) : (
          <div className="w-full h-full flex items-center justify-center text-ink-600">
            <ImageIcon className="w-10 h-10" />
          </div>
        )}
        {card.aiGenerated && (
          <div className="absolute top-3 left-3">
            <Badge
              variant="brand"
              size="sm"
              className="flex items-center gap-1 shadow-soft"
            >
              <Sparkles className="w-3 h-3" />
              AI
            </Badge>
          </div>
        )}
        <div className="absolute top-2 right-2 opacity-0 group-hover:opacity-100 transition-opacity duration-200">
          <div className="flex items-center gap-1" ref={menuRef}>
            <div className="relative">
              <Button
                size="sm"
                variant="surface"
                className="shadow-soft"
                onClick={() => setMenuOpen((v) => !v)}
              >
                <MoreHorizontal className="w-4 h-4" />
              </Button>
              {menuOpen && (
                <div className="absolute right-0 top-full mt-1 w-56 rounded-xl shadow-pop bg-surface border border-white/10 py-1.5 z-20 animate-fade-in">
                  <ActionItem
                    icon={<Pencil className="w-4 h-4" />}
                    label="Edit"
                    onClick={() => {
                      setEditing(true);
                      setMenuOpen(false);
                    }}
                  />
                  <ActionItem
                    icon={<ListTodo className="w-4 h-4" />}
                    label="Send to Tasks"
                    onClick={handleSendToTasks}
                  />
                  <ActionItem
                    icon={<MapIcon className="w-4 h-4" />}
                    label="Send to MESSMAP"
                    onClick={handleSendToMessmap}
                  />
                  <div className="h-px bg-night-800 my-1" />
                  <div className="relative" ref={exportRef}>
                    <ActionItem
                      icon={<Download className="w-4 h-4" />}
                      label="Export"
                      trailing
                      onClick={() => setExportOpen((v) => !v)}
                    />
                    {exportOpen && (
                      <div className="absolute left-full top-0 ml-1 w-44 rounded-xl shadow-pop bg-surface border border-white/10 py-1.5 z-30 animate-fade-in">
                        <ActionItem
                          icon={<FileSpreadsheet className="w-4 h-4" />}
                          label="Export CSV"
                          onClick={handleExportCSV}
                        />
                        <ActionItem
                          icon={<FileJson className="w-4 h-4" />}
                          label="Export JSON"
                          onClick={handleExportJSON}
                        />
                      </div>
                    )}
                  </div>
                  <div className="h-px bg-night-800 my-1" />
                  <ActionItem
                    icon={<Trash2 className="w-4 h-4" />}
                    label="Delete"
                    danger
                    onClick={() => {
                      setDeleteConfirm(true);
                      setMenuOpen(false);
                    }}
                  />
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      <div className="flex-1 flex flex-col gap-3 p-4">
        {editing ? (
          <div className="space-y-2">
            <Input
              value={editTitle}
              onChange={(e) => setEditTitle(e.target.value)}
              placeholder="Title"
              autoFocus
            />
            <textarea
              value={editBody}
              onChange={(e) => setEditBody(e.target.value)}
              placeholder="Description"
              rows={2}
              className={cn(
                'w-full rounded-lg border border-white/10 bg-surface px-3 py-2 text-sm',
                'focus:outline-none focus:ring-2 focus:ring-brand-200 focus:border-brand-400',
                'placeholder:text-ink-600 resize-none'
              )}
            />
            <Input
              value={editTags}
              onChange={(e) => setEditTags(e.target.value)}
              placeholder="Tags, comma separated"
            />
            <div className="flex gap-2">
              <Button size="sm" onClick={handleSaveEdit}>
                <Check className="w-4 h-4 mr-1" />
                Save
              </Button>
              <Button size="sm" variant="ghost" onClick={handleCancelEdit}>
                <X className="w-4 h-4 mr-1" />
                Cancel
              </Button>
            </div>
          </div>
        ) : (
          <>
            <div>
              <h3 className="font-semibold text-ink-900 text-base leading-snug line-clamp-1">
                {card.title ?? 'Untitled'}
              </h3>
              {card.body && (
                <p className="mt-1 text-sm text-ink-600 line-clamp-3">
                  {card.body}
                </p>
              )}
            </div>
            <TagChips />
            <div className="flex items-center justify-between pt-1 mt-auto">
              <span className="text-xs text-ink-600">
                {card.createdAt
                  ? new Date(card.createdAt).toLocaleDateString()
                  : ''}
              </span>
              <div className="flex items-center gap-1 sm:hidden">
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setEditing(true)}
                >
                  <Pencil className="w-4 h-4" />
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setDeleteConfirm(true)}
                >
                  <Trash2 className="w-4 h-4" />
                </Button>
              </div>
            </div>
          </>
        )}
      </div>

      <Modal
        open={deleteConfirm}
        onClose={() => setDeleteConfirm(false)}
        title="Delete Screenshot?"
        description="This action cannot be undone. The screenshot and its extracted data will be permanently removed."
        confirmText="Delete"
        cancelText="Cancel"
        variant="danger"
        onConfirm={handleDelete}
      />
    </Card>
  );
}

function ActionItem({
  icon,
  label,
  onClick,
  danger,
  trailing,
}: {
  icon: React.ReactNode;
  label: string;
  onClick: () => void;
  danger?: boolean;
  trailing?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'w-full flex items-center gap-2.5 px-3 py-2 text-sm text-left rounded-lg mx-1 w-[calc(100%-8px)]',
        'transition-colors',
        danger
          ? 'text-accent-rose hover:bg-accent-rose/10'
          : 'text-ink-700 hover:bg-night-900',
        trailing ? 'justify-between' : ''
      )}
    >
      <span className="flex items-center gap-2.5">
        {icon}
        {label}
      </span>
      {trailing && <span className="text-ink-600">›</span>}
    </button>
  );
}
