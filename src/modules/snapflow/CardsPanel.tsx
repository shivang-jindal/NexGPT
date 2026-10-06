import { useMemo, useState } from 'react';
import {
  GripVertical,
  Grid3X3,
  List,
  Search,
  SortAsc,
  SortDesc,
  SlidersHorizontal,
} from 'lucide-react';
import type { ScreenshotCard } from '@/shared/types';
import { Button } from '@/shared/components/Button';
import { Input } from '@/shared/components/Input';
import { EmptyState } from '@/shared/components/EmptyState';
import { Skeleton } from '@/shared/components/Skeleton';
import { cn } from '@/shared/utils/cn';
import SnapCard from './SnapCard';
import type { GalleryView } from './types';

interface CardsPanelProps {
  cards?: ScreenshotCard[];
  loading?: boolean;
  view?: GalleryView;
  onViewChange?: (view: GalleryView) => void;
  onUpdate?: (id: string, updates: Partial<ScreenshotCard>) => void;
  onDelete?: (id: string) => void;
  onAddTask?: (card: ScreenshotCard) => void;
  onReorder?: (orderedIds: string[]) => void;
  projectId?: string;
  searchable?: boolean;
  sortable?: boolean;
  title?: string;
  subtitle?: string;
  headerActions?: React.ReactNode;
  className?: string;
  emptyIcon?: React.ReactNode;
  emptyTitle?: string;
  emptyDescription?: string;
  emptyAction?: React.ReactNode;
}

export default function CardsPanel({
  cards = [],
  loading = false,
  view: controlledView,
  onViewChange,
  onUpdate,
  onDelete,
  onAddTask,
  onReorder,
  searchable = true,
  sortable = true,
  title,
  subtitle,
  headerActions,
  className,
  emptyIcon,
  emptyTitle,
  emptyDescription,
  emptyAction,
}: CardsPanelProps) {
  const [internalView, setInternalView] = useState<GalleryView>('grid');
  const view = controlledView ?? internalView;
  const [search, setSearch] = useState('');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [draggedId, setDraggedId] = useState<string | null>(null);
  const [dragOverId, setDragOverId] = useState<string | null>(null);

  const setView = (v: GalleryView) => {
    if (controlledView === undefined) setInternalView(v);
    onViewChange?.(v);
  };

  const filteredSorted = useMemo(() => {
    let list = [...cards];
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      list = list.filter(
        (c) =>
          c.title?.toLowerCase().includes(q) ||
          c.body?.toLowerCase().includes(q) ||
          (c.tags ?? []).some((t) => t.toLowerCase().includes(q))
      );
    }
    list.sort((a, b) => {
      const ad = a.createdAt ? new Date(a.createdAt).getTime() : 0;
      const bd = b.createdAt ? new Date(b.createdAt).getTime() : 0;
      return sortDir === 'desc' ? bd - ad : ad - bd;
    });
    return list;
  }, [cards, search, sortDir]);

  const handleDragStart = (id: string) => (e: React.DragEvent) => {
    setDraggedId(id);
    e.dataTransfer.effectAllowed = 'move';
  };

  const handleDragOver = (id: string) => (e: React.DragEvent) => {
    e.preventDefault();
    if (id !== draggedId) setDragOverId(id);
  };

  const handleDragLeave = () => setDragOverId(null);

  const handleDrop = (targetId: string) => (e: React.DragEvent) => {
    e.preventDefault();
    if (!draggedId || draggedId === targetId) {
      setDraggedId(null);
      setDragOverId(null);
      return;
    }
    const ids = filteredSorted.map((c) => c.id);
    const from = ids.indexOf(draggedId);
    const to = ids.indexOf(targetId);
    if (from === -1 || to === -1) return;
    const next = [...ids];
    next.splice(from, 1);
    next.splice(to, 0, draggedId);
    onReorder?.(next);
    setDraggedId(null);
    setDragOverId(null);
  };

  const handleDragEnd = () => {
    setDraggedId(null);
    setDragOverId(null);
  };

  return (
    <div className={cn('flex flex-col gap-4', className)}>
      {(title || subtitle || searchable || sortable || headerActions) && (
        <div className="flex flex-col sm:flex-row sm:items-start gap-3 sm:gap-4">
          <div className="flex-1 min-w-0">
            {title && (
              <h2 className="text-base font-semibold text-ink-900 leading-tight">
                {title}
              </h2>
            )}
            {subtitle && (
              <p className="text-sm text-ink-500 mt-0.5">{subtitle}</p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {searchable && (
              <div className="relative">
                <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-ink-600 pointer-events-none" />
                <Input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search screenshots..."
                  className="pl-9 w-48 sm:w-64"
                />
              </div>
            )}
            {sortable && (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'))}
                title={`Sort ${sortDir === 'asc' ? 'oldest first' : 'newest first'}`}
              >
                {sortDir === 'asc' ? (
                  <SortAsc className="w-4 h-4" />
                ) : (
                  <SortDesc className="w-4 h-4" />
                )}
              </Button>
            )}
            <div className="hidden sm:flex items-center rounded-lg border border-white/10 bg-surface p-0.5">
              <Button
                size="sm"
                variant={view === 'grid' ? 'surface' : 'ghost'}
                onClick={() => setView('grid')}
                className={cn(
                  view === 'grid' ? 'shadow-soft' : ''
                )}
              >
                <Grid3X3 className="w-4 h-4" />
              </Button>
              <Button
                size="sm"
                variant={view === 'list' ? 'surface' : 'ghost'}
                onClick={() => setView('list')}
                className={cn(
                  view === 'list' ? 'shadow-soft' : ''
                )}
              >
                <List className="w-4 h-4" />
              </Button>
            </div>
            {headerActions}
          </div>
        </div>
      )}

      {loading ? (
        view === 'grid' ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="rounded-2xl border border-white/10 overflow-hidden">
                <Skeleton className="aspect-video rounded-none" />
                <div className="p-4 space-y-3">
                  <Skeleton className="h-5 w-3/4" />
                  <Skeleton className="h-4 w-full" />
                  <Skeleton className="h-4 w-5/6" />
                  <div className="flex gap-1.5 pt-1">
                    <Skeleton className="h-5 w-14 rounded-full" />
                    <Skeleton className="h-5 w-14 rounded-full" />
                  </div>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            {Array.from({ length: 4 }).map((_, i) => (
              <div
                key={i}
                className="flex flex-col sm:flex-row gap-4 p-4 rounded-2xl border border-white/10 bg-surface"
              >
                <Skeleton className="w-full sm:w-40 h-32 rounded-xl" />
                <div className="flex-1 space-y-2.5">
                  <Skeleton className="h-5 w-2/3" />
                  <Skeleton className="h-4 w-full" />
                  <Skeleton className="h-4 w-3/4" />
                  <div className="flex gap-1.5 pt-1">
                    <Skeleton className="h-5 w-14 rounded-full" />
                    <Skeleton className="h-5 w-14 rounded-full" />
                    <Skeleton className="h-5 w-14 rounded-full" />
                  </div>
                </div>
              </div>
            ))}
          </div>
        )
      ) : filteredSorted.length === 0 ? (
        <EmptyState
          icon={
            emptyIcon ?? (
              <div className="w-14 h-14 rounded-2xl bg-night-800 text-ink-600 flex items-center justify-center">
                <SlidersHorizontal className="w-7 h-7" />
              </div>
            )
          }
          title={emptyTitle ?? 'No screenshots yet'}
          description={
            emptyDescription ??
            'Upload or analyze screenshots to see extracted intelligence here.'
          }
          action={emptyAction}
          className="py-16 sm:py-20"
        />
      ) : view === 'grid' ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {filteredSorted.map((card, idx) => (
            <div
              key={card.id ?? idx}
              draggable={!!onReorder && sortable}
              onDragStart={handleDragStart(card.id)}
              onDragOver={handleDragOver(card.id)}
              onDragLeave={handleDragLeave}
              onDrop={handleDrop(card.id)}
              onDragEnd={handleDragEnd}
              className={cn(
                'relative transition-all duration-200',
                draggedId === card.id && 'opacity-40 scale-95',
                dragOverId === card.id &&
                  onReorder &&
                  'ring-2 ring-brand-400 ring-offset-2 rounded-2xl'
              )}
            >
              {sortable && onReorder && (
                <div className="absolute top-2 left-2 z-10 hidden group-hover:flex w-7 h-7 rounded-lg bg-ink-900/90 backdrop-blur border border-white/10 text-ink-600 items-center justify-center cursor-grab active:cursor-grabbing shadow-soft">
                  <GripVertical className="w-4 h-4" />
                </div>
              )}
              <SnapCard
                card={card}
                view="grid"
                onUpdate={onUpdate}
                onDelete={onDelete}
                onAddTask={onAddTask}
              />
            </div>
          ))}
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {filteredSorted.map((card, idx) => (
            <div
              key={card.id ?? idx}
              draggable={!!onReorder && sortable}
              onDragStart={handleDragStart(card.id)}
              onDragOver={handleDragOver(card.id)}
              onDragLeave={handleDragLeave}
              onDrop={handleDrop(card.id)}
              onDragEnd={handleDragEnd}
              className={cn(
                'transition-all duration-200',
                draggedId === card.id && 'opacity-40',
                dragOverId === card.id &&
                  onReorder &&
                  'ring-2 ring-brand-400 ring-offset-2 rounded-2xl'
              )}
            >
              <SnapCard
                card={card}
                view="list"
                onUpdate={onUpdate}
                onDelete={onDelete}
                onAddTask={onAddTask}
              />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
