/**
 * Blockers tab.
 *
 * ## Why this file exists
 *
 * `ProjectLayout` advertised a "Blockers" tab in its nav from the start, but no route
 * was ever registered for it. Clicking it sent the router to a path with no match, which
 * fell through to the project index — so the tab silently reloaded the Overview and the
 * user saw no change at all. A nav item that does nothing is worse than no nav item,
 * because it advertises a capability the app does not have.
 *
 * The store already had everything needed (`blockers`, `addBlocker`,
 * `toggleBlockerResolved`), so the data was there and only the surface was missing.
 */
import { useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
import { useWorkOSStore } from '@/shared/store/useWorkOSStore';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  EmptyState,
  Input,
  Textarea,
} from '@/shared/components/ui';
import { CheckCircle2, Plus } from 'lucide-react';
import { format, formatDistanceToNow } from 'date-fns';
import type { BlockerSeverity, Blocker } from '@/shared/types';

/**
 * Severity tone, using the `severity-*` badge variants that already exist.
 *
 * Only `critical` and `high` keep a hue, matching the monochrome rule used everywhere
 * else: severity is carried by fill weight and text brightness, and red is reserved for
 * states where the colour cue itself carries meaning.
 */
const severityVariant: Record<BlockerSeverity, 'severity-low' | 'severity-medium' | 'severity-high' | 'severity-critical'> =
  {
    low: 'severity-low',
    medium: 'severity-medium',
    high: 'severity-high',
    critical: 'severity-critical',
  };

/**
 * Open first, resolved last, then most severe, then newest.
 *
 * A blocker you are stuck on is the reason you opened this tab, so it must not be buried
 * under resolved history.
 *
 * Exported so it can be tested directly. The default view filters resolved blockers out
 * *before* sorting, so the `a.resolved !== b.resolved` branch below never executes in a
 * normal render — asserting the ordering through the rendered HTML alone would never
 * exercise it, and would pass even if this line were inverted.
 */
export function byUrgency(a: Blocker, b: Blocker): number {
  if (a.resolved !== b.resolved) return a.resolved ? 1 : -1;
  const rank: Record<BlockerSeverity, number> = { critical: 0, high: 1, medium: 2, low: 3 };
  const bySeverity = rank[a.severity] - rank[b.severity];
  if (bySeverity !== 0) return bySeverity;
  return (b.createdAt ?? '').localeCompare(a.createdAt ?? '');
}

export function ProjectBlockersTab() {
  const { project: projectId = '' } = useParams();
  const allBlockers = useWorkOSStore((s) => s.blockers);
  const addBlocker = useWorkOSStore((s) => s.addBlocker);
  const toggleBlockerResolved = useWorkOSStore((s) => s.toggleBlockerResolved);

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [severity, setSeverity] = useState<BlockerSeverity>('medium');
  const [showResolved, setShowResolved] = useState(false);

  const blockers = useMemo(
    () =>
      allBlockers
        .filter((b) => b.projectId === projectId)
        .filter((b) => showResolved || !b.resolved)
        .sort(byUrgency),
    [allBlockers, projectId, showResolved],
  );

  const openCount = useMemo(
    () => allBlockers.filter((b) => b.projectId === projectId && !b.resolved).length,
    [allBlockers, projectId],
  );
  const resolvedCount = useMemo(
    () => allBlockers.filter((b) => b.projectId === projectId && b.resolved).length,
    [allBlockers, projectId],
  );

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) return;
    addBlocker({
      projectId,
      title: title.trim(),
      description: description.trim() || undefined,
      severity,
    });
    setTitle('');
    setDescription('');
    setSeverity('medium');
  }

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>Raise a blocker</CardTitle>
          <CardDescription>
            Anything stopping work from moving. {openCount} open, {resolvedCount} resolved.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={submit} className="space-y-3">
            <Input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="What is blocking progress?"
              aria-label="Blocker title"
            />
            <Textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Optional detail — what is it blocking, and who can unblock it?"
              rows={3}
              aria-label="Blocker detail"
            />
            <div className="flex flex-wrap items-center gap-3">
              <label htmlFor="blocker-severity" className="text-xs text-ink-500">
                Severity
              </label>
              <select
                id="blocker-severity"
                value={severity}
                onChange={(e) => setSeverity(e.target.value as BlockerSeverity)}
                className="rounded-lg border border-white/10 bg-surface px-2.5 py-1.5 text-xs text-ink-700"
              >
                <option value="low">Low</option>
                <option value="medium">Medium</option>
                <option value="high">High</option>
                <option value="critical">Critical</option>
              </select>
              <Button type="submit" size="sm" disabled={!title.trim()} leftIcon={<Plus className="w-4 h-4" />}>
                Raise blocker
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {blockers.length === 0 ? (
        <EmptyState
          icon={<CheckCircle2 className="w-6 h-6" />}
          title={openCount === 0 ? 'Nothing is blocked' : 'No resolved blockers'}
          description={
            openCount === 0
              ? 'Every task in this project is moving. Raise a blocker above if that changes.'
              : 'Nothing matches this filter yet.'
          }
          action={
            resolvedCount > 0 ? (
              { label: showResolved ? 'Hide resolved' : 'Show resolved', onClick: () => setShowResolved((v) => !v) }
            ) : undefined
          }
        />
      ) : (
        <ul className="space-y-3">
          {blockers.map((b) => (
            <li key={b.id}>
              <Card>
                <CardContent className="flex items-start gap-4">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge severity={b.severity} size="sm">
                        {b.severity}
                      </Badge>
                      {b.resolved && (
                        <Badge variant="success" size="sm">
                          resolved
                        </Badge>
                      )}
                      <span
                        className={
                          b.resolved
                            ? 'font-medium text-ink-500 line-through'
                            : 'font-medium text-ink-100'
                        }
                      >
                        {b.title}
                      </span>
                    </div>
                    {b.description && (
                      <p className="mt-1.5 text-sm text-ink-500">{b.description}</p>
                    )}
                    <p className="mt-1.5 text-xs text-ink-500">
                      Raised {format(new Date(b.createdAt), 'd MMM yyyy')} ·{' '}
                      {formatDistanceToNow(new Date(b.createdAt), { addSuffix: true })}
                      {b.resolvedAt && (
                        <>
                          {' · '}cleared {format(new Date(b.resolvedAt), 'd MMM yyyy')}
                        </>
                      )}
                    </p>
                  </div>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => toggleBlockerResolved(b.id)}
                    aria-label={b.resolved ? `Reopen blocker: ${b.title}` : `Resolve blocker: ${b.title}`}
                  >
                    {b.resolved ? 'Reopen' : 'Resolve'}
                  </Button>
                </CardContent>
              </Card>
            </li>
          ))}
        </ul>
      )}

      {resolvedCount > 0 && blockers.length > 0 && (
        <div className="flex justify-center">
          <Button variant="ghost" size="sm" onClick={() => setShowResolved((v) => !v)}>
            {showResolved ? 'Hide resolved blockers' : `Show ${resolvedCount} resolved`}
          </Button>
        </div>
      )}
    </div>
  );
}