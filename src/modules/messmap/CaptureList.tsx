import * as React from 'react';
import { useWorkOSStore, EmptyState, cn } from '../../shared';
import type { Capture } from '../../shared/types';
import { CaptureCard, type ExtractedItem, type ExtractedSection } from './CaptureCard';

export interface CaptureListProps {
  /** Omit to show every capture (including unfiled inbox items). */
  projectId?: string;
  limit?: number;
  onSelect?: (capture: Capture) => void;
  /** Custom renderer for one extracted item. */
  renderItem?: (props: { type: ExtractedSection; item: ExtractedItem }) => React.ReactNode;
  emptyTitle?: string;
  emptyDescription?: string;
  className?: string;
}

export const CaptureList: React.FC<CaptureListProps> = ({
  projectId,
  limit,
  onSelect,
  renderItem,
  emptyTitle = 'No captures yet',
  emptyDescription = 'Capture text or images to extract tasks, requirements, deadlines, and blockers.',
  className,
}) => {
  // Subscribe to the collection so the list re-renders on every change.
  const captures = useWorkOSStore((s) => s.captures);

  const scoped = React.useMemo(() => {
    const list = projectId ? captures.filter((c) => c.projectId === projectId) : captures;
    const sorted = [...list].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return limit ? sorted.slice(0, limit) : sorted;
  }, [captures, projectId, limit]);

  if (scoped.length === 0) {
    return (
      <EmptyState
        title={emptyTitle}
        description={emptyDescription}
        className={className}
        size="sm"
      />
    );
  }

  return (
    <div className={cn('flex flex-col gap-3', className)}>
      {scoped.map((c) => (
        <div
          key={c.id}
          onClick={() => onSelect?.(c)}
          className={onSelect ? 'cursor-pointer' : undefined}
        >
          <CaptureCard capture={c} renderItem={renderItem} />
        </div>
      ))}
    </div>
  );
};
