import * as React from 'react';
import { Sparkles, CheckCircle2, HelpCircle, XCircle, Pencil } from 'lucide-react';
import {
  useWorkOSStore,
  Drawer,
  Button,
  Badge,
  Chip,
  Progress,
  Textarea,
  cn,
} from '../../shared';
import type { AIStatus, EntityType } from '../../shared/types';

/**
 * The shape this drawer needs from whatever entity it is describing.
 *
 * Exported because three call sites hold a drawer in local state, and each of them had
 * declared `entity: any` — discarding the exact check this interface performs. The
 * drawer reads six fields and no more; anything with an `id` and optional AI metadata
 * satisfies it structurally, which is precisely why the three page types below all fit.
 */
export interface AIMetaEntity {
  id: string;
  title?: string;
  description?: string;
  aiSource?: string;
  aiConfidence?: number;
  aiStatus?: AIStatus;
}

interface AIMetaDrawerProps {
  open: boolean;
  onClose: () => void;
  entity: AIMetaEntity | null;
  entityType: EntityType;
}

/**
 * Presentation per AI status. `Partial` so the drawer still renders for the
 * newer statuses (`NEEDS_REVIEW`, `ERROR`) added after this map was written.
 */
const statusMeta: Partial<
  Record<AIStatus, { label: string; icon: React.ComponentType<{ className?: string }>; pill: string }>
> = {
  CONFIRMED: { label: 'CONFIRMED', icon: CheckCircle2, pill: 'ai-confirmed' },
  INFERRED: { label: 'INFERRED', icon: Sparkles, pill: 'ai-inferred' },
  UNCERTAIN: { label: 'UNCERTAIN', icon: HelpCircle, pill: 'ai-uncertain' },
  REJECTED: { label: 'REJECTED', icon: XCircle, pill: 'ai-rejected' },
  NEEDS_REVIEW: { label: 'NEEDS REVIEW', icon: HelpCircle, pill: 'ai-uncertain' },
  ERROR: { label: 'ERROR', icon: XCircle, pill: 'ai-rejected' },
};

const FALLBACK_META = {
  label: 'UNKNOWN',
  icon: HelpCircle,
  pill: 'ai-uncertain',
} as const;

export const AIMetaDrawer: React.FC<AIMetaDrawerProps> = ({
  open,
  onClose,
  entity,
  entityType,
}) => {
  const { confirmAI, markUncertainAI, rejectAI, updateEntity } = useWorkOSStore();
  const [editMode, setEditMode] = React.useState(false);
  const [draftTitle, setDraftTitle] = React.useState('');
  const [draftDescription, setDraftDescription] = React.useState('');

  React.useEffect(() => {
    if (entity) {
      setDraftTitle(entity.title ?? '');
      setDraftDescription(entity.description ?? '');
      setEditMode(false);
    }
  }, [entity?.id, entity]);

  if (!entity) return null;

  const status = entity.aiStatus ?? 'INFERRED';
  const meta = statusMeta[status] ?? FALLBACK_META;
  const StatusIcon = meta.icon;
  const pct = Math.round((entity.aiConfidence ?? 0) * 100);
  const variant =
    pct >= 85 ? 'emerald' : pct >= 65 ? 'brand' : pct >= 40 ? 'amber' : 'rose';

  const handleSave = () => {
    if (!entity) return;
    updateEntity(entityType, entity.id, {
      title: draftTitle,
      description: draftDescription,
    });
    setEditMode(false);
  };

  return (
    <Drawer
      open={open}
      onClose={onClose}
      size="md"
      title={
        <div className="flex flex-col gap-2">
          <span className="text-sm font-medium text-ink-500">{entityType} AI status</span>
          <div className="flex items-center gap-2">
            <span
              className={cn(
                'inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold tracking-wide border',
                meta.pill === 'ai-confirmed' && 'bg-white/[0.10] text-ink-500 border-white/[0.12]',
                meta.pill === 'ai-inferred' && 'bg-brand-50 text-brand-700 border-brand-200',
                meta.pill === 'ai-uncertain' && 'bg-white/[0.08] text-ink-700 border-white/[0.12]',
                meta.pill === 'ai-rejected' && 'bg-rose-500/[0.12] text-rose-300 border-rose-500/30',
              )}
            >
              <StatusIcon className="h-4 w-4" />
              {meta.label}
            </span>
          </div>
        </div>
      }
      subtitle={entity.title && !editMode ? entity.title : undefined}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Close
          </Button>
          {editMode ? (
            <Button
              onClick={handleSave}
              disabled={!draftTitle.trim()}
            >
              Save edits
            </Button>
          ) : (
            <>
              <Button
                variant="outline"
                onClick={() => {
                  rejectAI(entityType, entity.id);
                  onClose();
                }}
              >
                Reject
              </Button>
              <Button
                variant="secondary"
                onClick={() => {
                  markUncertainAI(entityType, entity.id);
                }}
              >
                Mark Uncertain
              </Button>
              <Button
                onClick={() => {
                  confirmAI(entityType, entity.id);
                }}
              >
                Confirm
              </Button>
            </>
          )}
        </>
      }
    >
      <div className="flex flex-col gap-5">
        <section>
          <div className="mb-2 flex items-center justify-between">
            <h4 className="text-xs font-semibold uppercase tracking-wider text-ink-500">
              AI Confidence
            </h4>
            <span className="text-xs font-semibold text-ink-700">{pct}%</span>
          </div>
          <Progress value={pct} variant={variant} />
          <p className="mt-2 text-xs text-ink-500">
            Model confidence in this extracted {entityType.toLowerCase()}.
          </p>
        </section>

        <section>
          <h4 className="mb-2 text-xs font-semibold uppercase tracking-wider text-ink-500">
            Source snippet
          </h4>
          <div className="rounded-xl border border-white/10 bg-night-900 p-3.5 font-mono text-xs leading-relaxed text-ink-700">
            {entity.aiSource || 'No source captured.'}
          </div>
        </section>

        <section>
          <div className="mb-2 flex items-center justify-between">
            <h4 className="text-xs font-semibold uppercase tracking-wider text-ink-500">
              Content
            </h4>
            {!editMode && (
              <Button
                variant="ghost"
                size="sm"
                leftIcon={<Pencil className="h-3.5 w-3.5" />}
                onClick={() => setEditMode(true)}
              >
                Edit
              </Button>
            )}
          </div>
          {editMode ? (
            <div className="flex flex-col gap-3">
              <Textarea
                value={draftTitle}
                onChange={(e) => setDraftTitle(e.target.value)}
                rows={2}
                placeholder="Title"
              />
              <Textarea
                value={draftDescription}
                onChange={(e) => setDraftDescription(e.target.value)}
                rows={4}
                placeholder="Description (optional)"
              />
            </div>
          ) : (
            <div className="rounded-xl border border-white/10 p-4">
              {entity.description ? (
                <>
                  <p className="text-sm font-semibold text-ink-900">{entity.title}</p>
                  <p className="mt-2 text-sm leading-relaxed text-ink-600">
                    {entity.description}
                  </p>
                </>
              ) : (
                <p className="text-sm text-ink-700">{entity.title || '—'}</p>
              )}
            </div>
          )}
        </section>

        <section>
          <h4 className="mb-2 text-xs font-semibold uppercase tracking-wider text-ink-500">
            Quick actions
          </h4>
          <div className="flex flex-wrap gap-2">
            {/*
              These were `<Badge onClick>`, i.e. a `<span>` carrying an onClick. They
              looked clickable and were completely unreachable by keyboard — no role, not
              focusable, Enter and Space did nothing — so an entity's AI status could only
              be changed with a mouse. `Chip` renders a real `<button>` when it is given
              an onClick, which is what these always were.
            */}
            <Chip variant="success" size="sm" onClick={() => confirmAI(entityType, entity.id)}>
              Mark confirmed
            </Chip>
            <Chip variant="warning" size="sm" onClick={() => updateEntity(entityType, entity.id, { aiStatus: 'INFERRED' })}>
              Mark inferred
            </Chip>
            <Chip variant="danger" size="sm" onClick={() => markUncertainAI(entityType, entity.id)}>
              Mark uncertain
            </Chip>
          </div>
        </section>
      </div>
    </Drawer>
  );
};
