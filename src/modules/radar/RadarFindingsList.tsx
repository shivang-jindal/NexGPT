import * as React from 'react';
import type { Finding, Severity, FindingType } from '../../shared/types';
import { EmptyState, cn } from '../../shared';
import { FindingRow } from './FindingRow';

export interface RadarFindingsListProps {
  findings: Finding[];
  filterSeverity?: Severity | 'all';
  filterType?: FindingType | 'all';
  resolvedFilter?: 'all' | 'resolved' | 'unresolved';
  onBadgeClick?: (finding: Finding) => void;
  groupBy?: 'none' | 'severity' | 'project';
  className?: string;
  emptyTitle?: string;
  emptyDescription?: string;
}

const severityOrder: Severity[] = ['critical', 'high', 'medium', 'low'];

const typeLabel: Record<FindingType, string> = {
  gap: 'Gaps',
  conflict: 'Conflicts',
  ambiguity: 'Ambiguities',
  risk: 'Risks',
  missing: 'Missing',
};

export const RadarFindingsList: React.FC<RadarFindingsListProps> = ({
  findings,
  filterSeverity = 'all',
  filterType = 'all',
  resolvedFilter = 'all',
  onBadgeClick,
  groupBy = 'severity',
  className,
  emptyTitle = 'No findings match your filters',
  emptyDescription = 'Adjust filters or run a new Radar scan to surface requirements issues.',
}) => {
  const filtered = findings.filter((f) => {
    if (filterSeverity !== 'all' && f.severity !== filterSeverity) return false;
    if (filterType !== 'all' && f.type !== filterType) return false;
    if (resolvedFilter === 'resolved' && !f.resolved) return false;
    if (resolvedFilter === 'unresolved' && f.resolved) return false;
    return true;
  });

  if (filtered.length === 0) {
    return (
      <EmptyState
        title={emptyTitle}
        description={emptyDescription}
        className={className}
      />
    );
  }

  let content: React.ReactNode;

  if (groupBy === 'severity') {
    content = severityOrder.map((sev) => {
      const items = filtered.filter((f) => f.severity === sev);
      if (items.length === 0) return null;
      return (
        <div key={sev} className="space-y-2">
          <div className="flex items-center gap-2 px-1">
            <span className="text-xs font-semibold uppercase tracking-wider capitalize text-ink-500">
              {sev}
            </span>
            <span className="text-xs font-medium text-ink-600">
              · {items.length}
            </span>
            <div className="h-px flex-1 bg-night-800" />
          </div>
          <div className="space-y-2">
            {items.map((f) => (
              <FindingRow
                key={f.id}
                finding={f}
                onBadgeClick={() => onBadgeClick?.(f)}
              />
            ))}
          </div>
        </div>
      );
    });
  } else if (groupBy === 'project') {
    const byProject = new Map<string | undefined, Finding[]>();
    filtered.forEach((f) => {
      const k = f.projectId ?? '__none';
      if (!byProject.has(k)) byProject.set(k, []);
      byProject.get(k)!.push(f);
    });
    content = Array.from(byProject.entries()).map(([projectId, items]) => (
      <div key={projectId} className="space-y-2">
        <div className="flex items-center gap-2 px-1">
          <span className="text-xs font-semibold uppercase tracking-wider text-ink-500">
            {projectId === '__none' ? 'Unassigned' : `Project ${projectId}`}
          </span>
          <span className="text-xs font-medium text-ink-600">· {items.length}</span>
          <div className="h-px flex-1 bg-night-800" />
        </div>
        <div className="space-y-2">
          {items.map((f) => (
            <FindingRow
              key={f.id}
              finding={f}
              onBadgeClick={() => onBadgeClick?.(f)}
            />
          ))}
        </div>
      </div>
    ));
  } else {
    content = (
      <div className="space-y-2">
        {filtered.map((f) => (
          <FindingRow
            key={f.id}
            finding={f}
            onBadgeClick={() => onBadgeClick?.(f)}
          />
        ))}
      </div>
    );
  }

  return (
    <div className={cn('flex flex-col gap-5', className)}>
      {content}
    </div>
  );
};

export { typeLabel as findingTypeLabel };
