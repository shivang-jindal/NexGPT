import * as React from 'react';
import {
  FolderKanban,
  ShieldAlert,
  List,
  Scan,
  ChevronRight,
  CheckCircle2,
  Circle,
} from 'lucide-react';
import {
  useWorkOSStore,
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
  Button,
  Badge,
  criticalityVariant,
  cn,
} from '../../shared';
import type { Requirement, Finding, Severity, FindingType } from '../../shared/types';
import { FindingSeverityCounters } from './FindingSeverityCounters';
import { RadarFindingsList } from './RadarFindingsList';
import { AIMetaDrawer, type AIMetaEntity } from '../messmap/AIMetaDrawer';
import type { EntityType } from '../../shared/types';

interface RequirementsListPageContentProps {
  projectId?: string;
  compact?: boolean;
}

export const RequirementsListPageContent: React.FC<RequirementsListPageContentProps> = ({
  projectId,
  compact = false,
}) => {
  const {
    projects,
    captures,
    getFindingsByProject,
    runRadarScan,
    pushToast,
  } = useWorkOSStore();

  const effectiveProjectId =
    projectId ??
    projects.find((p) => p.id === useWorkOSStore.getState().currentProjectId)?.id ??
    projects[0]?.id;

  const project = projects.find((p) => p.id === effectiveProjectId);

  const requirements = React.useMemo(() => {
    const list: Requirement[] = [];
    captures.forEach((c) => {
      if (effectiveProjectId && c.projectId !== effectiveProjectId) return;
      list.push(...c.requirements);
    });
    return list;
  }, [captures, effectiveProjectId]);

  const findings = effectiveProjectId
    ? getFindingsByProject(effectiveProjectId)
    : [];

  const [selectedId, setSelectedId] = React.useState<string | null>(null);
  const [severityFilter, setSeverityFilter] = React.useState<Severity | 'all'>('all');
  const [typeFilter, setTypeFilter] = React.useState<FindingType | 'all'>('all');
  const [scanning, setScanning] = React.useState(false);
  const [drawer, setDrawer] = React.useState<{
    open: boolean;
    entity: AIMetaEntity | null;
    type: EntityType;
  }>({ open: false, entity: null, type: 'Finding' });

  const handleScan = async () => {
    if (!effectiveProjectId) {
      pushToast('Select a project to scan', 'error');
      return;
    }
    setScanning(true);
    try {
      const created = await runRadarScan(effectiveProjectId);
      pushToast(`Scanned · ${created.length} new findings`, 'success');
    } catch (err) {
      pushToast(err instanceof Error ? `Scan failed: ${err.message}` : 'Scan failed', 'error');
    } finally {
      setScanning(false);
    }
  };

  return (
    <div className={cn('flex flex-col gap-5', compact && 'gap-4')}>
      {project && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-50 text-brand-700 border border-brand-200">
              <FolderKanban className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-lg font-semibold text-ink-900">
                {project.name}
              </h2>
              <p className="text-sm text-ink-500">Requirements & Radar panel</p>
            </div>
          </div>
          <Button
            size="sm"
            leftIcon={<Scan className="h-4 w-4" />}
            onClick={handleScan}
            loading={scanning}
          >
            {scanning ? 'Scanning…' : 'Radar Scan'}
          </Button>
        </div>
      )}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <div className="lg:col-span-1 space-y-4">
          <Card>
            <CardHeader>
              <div className="flex items-center gap-2">
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-white/[0.10] text-ink-500 border border-white/[0.12]">
                  <List className="h-4 w-4" />
                </div>
                <div>
                  <CardTitle className="!text-sm">Requirements</CardTitle>
                  <CardDescription>{requirements.length} total</CardDescription>
                </div>
              </div>
            </CardHeader>
            <CardContent>
              <div className="space-y-2 max-h-[520px] overflow-y-auto pr-1">
                {requirements.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-white/10 bg-surface-soft px-4 py-6 text-center text-xs text-ink-500">
                    No requirements yet. Capture some in MessMap first.
                  </div>
                ) : (
                  requirements.map((r) => {
                    const active = selectedId === r.id;
                    return (
                      <button
                        key={r.id}
                        onClick={() => {
                          setSelectedId(active ? null : r.id);
                          setDrawer({ open: true, entity: r, type: 'Requirement' });
                        }}
                        className={cn(
                          'w-full flex items-start gap-3 rounded-xl border p-3 text-left transition',
                          active
                            ? 'border-brand-500 bg-brand-50/60 ring-2 ring-brand-500/[0.15]'
                            : 'border-white/10 bg-surface hover:border-white/10 hover:bg-night-900',
                        )}
                      >
                        <div
                          className={cn(
                            'mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg',
                            r.status === 'validated'
                              ? 'bg-white/[0.10] text-ink-500'
                              : r.status === 'in_progress'
                              ? 'bg-brand-50 text-brand-600'
                              : r.status === 'rejected'
                              ? 'bg-rose-500/[0.12] text-rose-300'
                              : 'bg-night-800 text-ink-500',
                          )}
                        >
                          {r.status === 'validated' ? (
                            <CheckCircle2 className="h-3.5 w-3.5" />
                          ) : (
                            <Circle className="h-3.5 w-3.5" />
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
{/* Rendered only when a criticality is actually set. `criticality` is optional
 * on the domain type, so this previously emitted an empty pill whose variant was
 * the unmapped string "criticality-undefined". */}
                            {criticalityVariant(r.criticality) && (
                              <Badge variant={criticalityVariant(r.criticality)} size="sm">
                                {r.criticality}
                              </Badge>
                            )}
                            <Badge aiStatus={r.aiStatus} size="sm">
                              AI
                            </Badge>
                          </div>
                          <p className="mt-1 line-clamp-2 text-sm font-medium text-ink-800">
                            {r.title}
                          </p>
                        </div>
                        <ChevronRight className={cn(
                          'h-4 w-4 shrink-0 text-ink-600 mt-1 transition',
                          active && 'rotate-90 text-brand-500',
                        )} />
                      </button>
                    );
                  })
                )}
              </div>
            </CardContent>
          </Card>
        </div>

        <div className="lg:col-span-2 space-y-5">
          <Card>
            <CardHeader>
              <div className="flex items-center gap-2">
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-rose-500/[0.12] text-rose-300 border border-rose-500/30">
                  <ShieldAlert className="h-4 w-4" />
                </div>
                <div>
                  <CardTitle className="!text-sm">
                    Radar for {project?.name ?? 'this project'}
                  </CardTitle>
                  <CardDescription>
                    {findings.filter((f) => !f.resolved).length} open · {findings.length} total
                  </CardDescription>
                </div>
              </div>
            </CardHeader>
            <CardContent>
              <FindingSeverityCounters
                findings={findings}
                onSelectSeverity={(s) => setSeverityFilter(s)}
                selectedSeverity={severityFilter}
              />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-ink-500">
                    Types
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {(['all', 'gap', 'conflict', 'ambiguity', 'risk', 'missing'] as const).map((t) => (
                    <button
                      key={t}
                      onClick={() => setTypeFilter(t)}
                      className={cn(
                        'rounded-lg border px-2.5 py-1 text-[11px] font-medium transition',
                        typeFilter === t
                          ? 'border-ink-800 bg-ink-800 text-ink-50'
                          : 'border-white/10 bg-surface text-ink-600 hover:bg-night-900',
                      )}
                    >
                      {t === 'all' ? 'All' : t.charAt(0).toUpperCase() + t.slice(1)}
                    </button>
                  ))}
                </div>
              </div>
            </CardHeader>
            <CardContent>
              <RadarFindingsList
                findings={findings}
                filterSeverity={severityFilter}
                filterType={typeFilter}
                resolvedFilter="unresolved"
                groupBy="none"
                onBadgeClick={(f) => setDrawer({ open: true, entity: f, type: 'Finding' })}
              />
            </CardContent>
          </Card>
        </div>
      </div>

      <AIMetaDrawer
        open={drawer.open}
        onClose={() => setDrawer((d) => ({ ...d, open: false }))}
        entity={drawer.entity}
        entityType={drawer.type}
      />
    </div>
  );
};
