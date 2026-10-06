import * as React from 'react';
import {
  Radar as RadarIcon,
  FolderKanban,
  Play,
  Filter,
  CheckCircle2,
  Circle,
  Scan,
} from 'lucide-react';

/**
 * Filter-chip styling.
 *
 * This page has three separate chip groups (type, resolution, severity) and each
 * one used to carry its own inline class string, so they drifted apart: two
 * different "active" treatments and two different heights on the same screen.
 * One shared definition keeps all three identical â€” same box, same active state.
 *
 * `h-7` puts chips on the same rung as `.btn-sm`, and the active state is a
 * raised white wash rather than a solid light pill, so a row of chips reads as
 * one control instead of competing with the page's primary button.
 */
const CHIP_BASE =
  'inline-flex h-7 items-center gap-1.5 rounded-lg border px-3 text-xs font-medium transition-colors';
const CHIP_ACTIVE = 'border-white/[0.18] bg-white/[0.12] text-ink-800';
const CHIP_IDLE =
  'border-white/[0.08] bg-transparent text-ink-500 hover:bg-white/[0.05] hover:text-ink-700';
import {
  useWorkOSStore,
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
  Button,
  Badge,
  cn,
} from '../../shared';
import type { Severity, FindingType } from '../../shared/types';
import { FindingSeverityCounters } from './FindingSeverityCounters';
import { RadarFindingsList, findingTypeLabel } from './RadarFindingsList';
import { AIMetaDrawer } from '../messmap/AIMetaDrawer';
import type { Finding } from '../../shared/types';
import type { EntityType } from '../../shared/types';

type SeverityChip = Severity | 'all';
type TypeChip = FindingType | 'all';

export const RadarPage: React.FC = () => {
  const {
    findings,
    projects,
    currentProjectId,
    setCurrentProjectId,
    getFindingsByProject,
    runRadarScan,
    pushToast,
  } = useWorkOSStore();

  const [projectFilter, setProjectFilter] = React.useState<string | 'all'>(
    currentProjectId ?? 'all',
  );
  const [severityFilter, setSeverityFilter] = React.useState<SeverityChip>('all');
  const [typeFilter, setTypeFilter] = React.useState<TypeChip>('all');
  const [resolvedFilter, setResolvedFilter] = React.useState<
    'all' | 'resolved' | 'unresolved'
  >('unresolved');
  const [scanning, setScanning] = React.useState(false);
  const [drawer, setDrawer] = React.useState<{
    open: boolean;
    entity: Finding | null;
    type: EntityType;
  }>({ open: false, entity: null, type: 'Finding' });

  React.useEffect(() => {
    if (currentProjectId) setProjectFilter(currentProjectId);
  }, [currentProjectId]);

  const scopeProjectId = projectFilter === 'all' ? undefined : projectFilter;
  const scopedFindings = scopeProjectId
    ? getFindingsByProject(scopeProjectId)
    : findings;

  const handleRunScan = async () => {
    const pid = scopeProjectId || projects[0]?.id;
    if (!pid) {
      pushToast('Select a project to run the scan', 'error');
      return;
    }
    setScanning(true);
    try {
      const created = await runRadarScan(pid);
      pushToast(`Scan complete Â· ${created.length} new findings`, 'success');
    } catch (err) {
      pushToast(
        err instanceof Error ? `Scan failed: ${err.message}` : 'Scan failed',
        'error',
      );
    } finally {
      setScanning(false);
    }
  };

  const severities: SeverityChip[] = ['all', 'critical', 'high', 'medium', 'low'];
  const types: TypeChip[] = ['all', 'gap', 'conflict', 'ambiguity', 'risk', 'missing'];

  return (
    <div className="mx-auto w-full max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
      <header className="mb-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <div className="inline-flex items-center gap-1.5 rounded-full bg-white/[0.10] px-3 py-1 text-xs font-semibold text-ink-500 border border-white/[0.12]">
              <RadarIcon className="h-3.5 w-3.5" />
              Requirement Radar
            </div>
            <h1 className="mt-3 text-2xl font-bold tracking-tight text-ink-900 sm:text-3xl">
              Scan, triage, resolve requirements gaps
            </h1>
            <p className="mt-1 text-sm text-ink-500">
              Automatic detection of gaps, conflicts, ambiguities, risks, and missing requirements across your projects.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Button
              size="lg"
              leftIcon={<Play className="h-4 w-4" />}
              onClick={handleRunScan}
              loading={scanning}
              className="shadow-pop"
            >
              {scanning ? 'Scanningâ€¦' : 'Run Radar Scan'}
            </Button>
          </div>
        </div>
      </header>

      <FindingSeverityCounters
        findings={scopedFindings}
        onSelectSeverity={(s) => setSeverityFilter(s)}
        selectedSeverity={severityFilter}
        className="mb-6"
      />

      <Card className="mb-6">
        <CardHeader>
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex items-center gap-2">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-night-900 text-ink-700 border border-white/10">
                <Filter className="h-4 w-4" />
              </div>
              <div>
                <CardTitle className="!text-sm">Filters</CardTitle>
                <CardDescription>
                  Narrow down findings by project, severity, and type.
                </CardDescription>
              </div>
            </div>
            <div className="flex items-center gap-2 rounded-xl border border-white/10 bg-surface px-2 py-1 shadow-soft">
              <FolderKanban className="h-4 w-4 text-ink-500 ml-1" />
              <select
                value={projectFilter}
                onChange={(e) => {
                  setProjectFilter(e.target.value);
                  if (e.target.value !== 'all') {
                    setCurrentProjectId(e.target.value);
                  }
                }}
                className="bg-transparent text-sm font-medium text-ink-800 outline-none py-1.5 pr-2"
              >
                <option value="all">All projects</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <div>
            <div className="mb-2 flex items-center gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-ink-500">
                Severity
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {severities.map((s) => (
                <FilterChip
                  key={s}
                  active={severityFilter === s}
                  onClick={() => setSeverityFilter(s)}
                  label={s === 'all' ? 'All' : capitalize(s)}
                  variant={s}
                />
              ))}
            </div>
          </div>
          <div>
            <div className="mb-2 flex items-center gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-ink-500">
                Finding type
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {types.map((t) => (
                <button
                  key={t}
                  onClick={() => setTypeFilter(t)}
                  className={cn(CHIP_BASE, typeFilter === t ? CHIP_ACTIVE : CHIP_IDLE)}
                >
                  {t === 'all' ? 'All' : findingTypeLabel[t as FindingType]}
                </button>
              ))}
            </div>
          </div>
          <div>
            <div className="mb-2 flex items-center gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-ink-500">
                Resolution
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {(
                [
                  { k: 'all', label: 'All findings', Icon: null },
                  { k: 'unresolved', label: 'Unresolved', Icon: Circle },
                  { k: 'resolved', label: 'Resolved', Icon: CheckCircle2 },
                ] as const
              ).map((o) => (
                <button
                  key={o.k}
                  onClick={() => setResolvedFilter(o.k)}
                  className={cn(CHIP_BASE, resolvedFilter === o.k ? CHIP_ACTIVE : CHIP_IDLE)}
                >
                  {o.Icon && <o.Icon className={cn('h-3.5 w-3.5', resolvedFilter === o.k ? 'text-ink-700' : 'text-ink-500')} />}
                  {o.label}
                </button>
              ))}
            </div>
          </div>
        </CardContent>
      </Card>

      <RadarFindingsList
        findings={scopedFindings}
        filterSeverity={severityFilter}
        filterType={typeFilter}
        resolvedFilter={resolvedFilter}
        onBadgeClick={(f) => setDrawer({ open: true, entity: f, type: 'Finding' })}
        groupBy="severity"
      />

      <AIMetaDrawer
        open={drawer.open}
        onClose={() => setDrawer((d) => ({ ...d, open: false }))}
        entity={drawer.entity}
        entityType={drawer.type}
      />
    </div>
  );
};

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

const FilterChip: React.FC<{
  active: boolean;
  onClick: () => void;
  label: string;
  variant: string;
}> = ({ active, onClick, label, variant }) => {
  const colors: Record<string, string> = {
    critical: 'text-rose-300 border-rose-500/30 bg-rose-500/[0.12]',
    high: 'text-ink-600 border-white/[0.12] bg-white/[0.08]',
    medium: 'text-ink-700 border-white/[0.12] bg-white/[0.08]',
    low: 'text-ink-500 border-white/[0.12] bg-white/[0.10]',
  };
  return (
    <button
      onClick={onClick}
      className={cn(
        CHIP_BASE,
        active
          ? // Only a genuinely destructive severity keeps its hue; every other
            // active chip uses the same raised-white state as the other two groups.
            variant === 'critical'
            ? `${colors[variant]} shadow-[inset_0_0_0_1px_rgba(255,255,255,0.06)]`
            : CHIP_ACTIVE
          : CHIP_IDLE,
      )}
    >
      <Badge
        severity={variant as Severity}
        size="sm"
        withAIIcon={false}
      >
        {label}
      </Badge>
    </button>
  );
};
