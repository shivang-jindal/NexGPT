import * as React from 'react';
import {
  ShieldAlert,
  Check,
  Undo2,
  MessageSquare,
  Link2,
  X,
} from 'lucide-react';
import type { Finding, FindingType } from '../../shared/types';
import { Card, Badge, Button, Drawer, Textarea, cn } from '../../shared';
import { useWorkOSStore } from '../../shared/store/useWorkOSStore';

interface FindingRowProps {
  finding: Finding;
  onBadgeClick?: () => void;
  className?: string;
}

export const FindingRow: React.FC<FindingRowProps> = ({
  finding,
  onBadgeClick,
  className,
}) => {
  const { toggleFindingResolved, getFindingsByProject, projects } = useWorkOSStore();
  const [resolveOpen, setResolveOpen] = React.useState(false);
  const [note, setNote] = React.useState(finding.resolvedNote ?? '');
  const [editMode, setEditMode] = React.useState(false);

  const typeLabel: Record<FindingType, string> = {
    gap: 'Gap',
    conflict: 'Conflict',
    ambiguity: 'Ambiguity',
    risk: 'Risk',
    missing: 'Missing',
  };
  /** Resolves the finding's type label, tolerating legacy uppercase kinds. */
  const typeText = typeLabel[finding.type as FindingType] ?? String(finding.type ?? 'Finding');

  const project = finding.projectId
    ? projects.find((p) => p.id === finding.projectId)
    : undefined;

  const doToggle = () => {
    if (!finding.resolved) {
      setEditMode(true);
      setResolveOpen(true);
    } else {
      toggleFindingResolved(finding.id);
    }
  };

  const submitResolve = () => {
    toggleFindingResolved(finding.id, note || undefined);
    setResolveOpen(false);
    setEditMode(false);
  };

  return (
    <>
      <Card
        className={cn(
          'overflow-hidden transition',
          finding.resolved && 'opacity-70',
          className,
        )}
      >
        <div className="flex items-start gap-4 p-4">
          <div
            className={cn(
              'mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border',
            finding.resolved
                ? 'bg-white/[0.10] text-ink-500 border-white/[0.12]'
                : 'bg-night-900 text-ink-600 border-white/10',
            )}
          >
            <ShieldAlert className="h-5 w-5" />
          </div>
          <div className="flex-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <Badge severity={finding.severity} size="sm">
                {finding.severity}
              </Badge>
              <Badge
                variant="outline"
                size="sm"
                className="capitalize"
              >
                {typeText}
              </Badge>
              <Badge
                aiStatus={finding.aiStatus}
                size="sm"
                className="cursor-pointer"
                onClick={onBadgeClick}
              >
                {finding.aiStatus}
              </Badge>
              {project && (
                <Badge variant="outline" size="sm" className="ml-auto">
                  <Link2 className="h-3 w-3 mr-1" />
                  {project.name}
                </Badge>
              )}
            </div>
            <h4
              className={cn(
                'mt-1.5 text-sm font-semibold',
                finding.resolved ? 'line-through text-ink-500' : 'text-ink-900',
              )}
            >
              {finding.title}
            </h4>
            {finding.description && (
              <p className="mt-1 text-sm leading-relaxed text-ink-600">
                {finding.description}
              </p>
            )}
            {finding.resolved && finding.resolvedNote && (
              <div className="mt-3 rounded-xl border border-white/[0.12] bg-white/[0.10]/60 px-3 py-2">
                <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-ink-500">
                  <Check className="h-3 w-3" />
                  Resolution note
                </div>
                <p className="mt-1 text-sm text-ink-500">{finding.resolvedNote}</p>
              </div>
            )}
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-white/10 bg-surface px-3 py-1.5 shadow-soft hover:bg-night-900">
                <input
                  type="checkbox"
                  checked={finding.resolved}
                  onChange={doToggle}
                  className="h-4 w-4 rounded border-white/[0.14] text-brand-600 focus:ring-brand-500/40"
                />
                <span className="text-xs font-medium text-ink-700">Resolved</span>
              </label>
              <Button
                size="sm"
                variant={finding.resolved ? 'outline' : 'secondary'}
                leftIcon={
                  finding.resolved ? (
                    <Undo2 className="h-3.5 w-3.5" />
                  ) : (
                    <MessageSquare className="h-3.5 w-3.5" />
                  )
                }
                onClick={() => {
                  setEditMode(!finding.resolved);
                  setNote(finding.resolvedNote ?? '');
                  setResolveOpen(true);
                }}
              >
                {finding.resolved ? 'Update note' : 'Resolve'}
              </Button>
            </div>
          </div>
        </div>
      </Card>

      <Drawer
        open={resolveOpen}
        onClose={() => setResolveOpen(false)}
        size="md"
        title={
          editMode || !finding.resolved ? 'Resolve finding' : 'Resolution note'
        }
        subtitle={finding.title}
        footer={
          <>
            <Button variant="ghost" onClick={() => setResolveOpen(false)}>
              Cancel
            </Button>
            {(editMode || !finding.resolved) && (
              <Button onClick={submitResolve}>
                {finding.resolved ? 'Save note' : 'Mark resolved'}
              </Button>
            )}
          </>
        }
      >
        <div className="space-y-4">
          <div>
            <label className="text-xs font-semibold uppercase tracking-wider text-ink-500">
              Finding detail
            </label>
            <div className="mt-2 rounded-xl border border-white/10 p-4">
              <div className="flex flex-wrap items-center gap-2">
                <Badge severity={finding.severity}>{finding.severity}</Badge>
                <Badge variant="outline">{typeText}</Badge>
              </div>
              <p className="mt-2 text-sm font-semibold text-ink-900">
                {finding.title}
              </p>
              {finding.description && (
                <p className="mt-1 text-sm leading-relaxed text-ink-600">
                  {finding.description}
                </p>
              )}
            </div>
          </div>
          <div>
            <div className="mb-1 flex items-center justify-between">
              <label className="text-xs font-semibold uppercase tracking-wider text-ink-500">
                Resolution note
              </label>
              {!editMode && finding.resolved && (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setEditMode(true)}
                >
                  Edit
                </Button>
              )}
            </div>
            {editMode || !finding.resolved ? (
              <Textarea
                rows={5}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Describe how the finding was resolved, links to PRs, decisions, etc."
              />
            ) : (
              <div className="rounded-xl border border-white/10 p-4 text-sm text-ink-700">
                {finding.resolvedNote || <span className="text-ink-600">No note provided.</span>}
              </div>
            )}
          </div>
        </div>
      </Drawer>
    </>
  );
};
