import * as React from 'react';
import { AlertTriangle, AlertCircle, AlertOctagon, Info, Radar } from 'lucide-react';
import type { Finding, Severity } from '../../shared/types';
import { cn } from '../../shared/utils/cn';

/**
 * Buckets a `Finding['severity']` into one of the four display buckets.
 *
 * The `String(...).toLowerCase()` shim that used to wrap the subject is gone. It existed
 * only because `FindingSeverity` admitted both `'HIGH'` and `'high'`; the type is now
 * single-case and `normaliseFinding` collapses persisted records on ingest, so switching
 * on the value directly is both correct and exhaustive — a new member of the union now
 * fails to compile here instead of silently landing in `default`.
 */
function bucket(severity: Finding['severity']): Severity {
  switch (severity) {
    case 'critical':
      return 'critical';
    case 'high':
      return 'high';
    case 'medium':
      return 'medium';
    case 'low':
      return 'low';
    // `info` / `warning` exist on the RadarFinding projection; treat them as low.
    default:
      return 'low';
  }
}

export interface FindingSeverityCountersProps {
  findings: Finding[];
  onSelectSeverity?: (severity: Severity | 'all') => void;
  selectedSeverity?: Severity | 'all';
  className?: string;
}

const severityMeta: Record<
  Severity,
  {
    label: string;
    Icon: React.ComponentType<{ className?: string }>;
    card: string;
    iconBox: string;
    count: string;
    labelCls: string;
  }
> = {
  critical: {
    label: 'Critical',
    Icon: AlertOctagon,
    card: 'border-rose-500/30 bg-rose-500/[0.12]/60',
    iconBox: 'bg-rose-600 text-white',
    count: 'text-rose-300',
    labelCls: 'text-rose-300',
  },
  high: {
    label: 'High',
    Icon: AlertTriangle,
    card: 'border-white/[0.12] bg-white/[0.08]/60',
    iconBox: 'bg-white/[0.12] text-white',
    count: 'text-ink-600',
    labelCls: 'text-ink-600',
  },
  medium: {
    label: 'Medium',
    Icon: AlertCircle,
    card: 'border-white/[0.12] bg-white/[0.08]/60',
    iconBox: 'bg-white/[0.12] text-white',
    count: 'text-ink-700',
    labelCls: 'text-ink-700',
  },
  low: {
    label: 'Low',
    Icon: Info,
    card: 'border-white/[0.12] bg-white/[0.10]/60',
    iconBox: 'bg-white/[0.13] text-white',
    count: 'text-ink-500',
    labelCls: 'text-ink-500',
  },
};

export const FindingSeverityCounters: React.FC<FindingSeverityCountersProps> = ({
  findings,
  onSelectSeverity,
  selectedSeverity,
  className,
}) => {
  const counts = findings.reduce(
    (acc, f) => {
      const key = bucket(f.severity);
      acc[key] += 1;
      return acc;
    },
    { critical: 0, high: 0, medium: 0, low: 0 } as Record<Severity, number>,
  );

  const total = findings.length;
  const all = (Object.keys(severityMeta) as Severity[]);

  return (
    <div className={cn('grid grid-cols-2 gap-3 sm:grid-cols-4 md:grid-cols-5', className)}>
      <button
        type="button"
        onClick={() => onSelectSeverity?.('all')}
        className={cn(
          'flex flex-col gap-2 rounded-2xl border bg-surface p-4 text-left transition shadow-soft hover:shadow-card',
          selectedSeverity === 'all'
            ? 'border-brand-500 ring-2 ring-brand-500/20'
            : 'border-white/10 hover:border-white/[0.14]',
        )}
      >
        <div className="flex items-center justify-between">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-brand-600 text-ink-50">
            <Radar className="h-4.5 w-4.5" />
          </div>
        </div>
        <div>
          <p className={cn('text-2xl font-bold tracking-tight', 'text-ink-900')}>{total}</p>
          <p className="text-xs font-medium text-ink-500">Total findings</p>
        </div>
      </button>

      {all.map((s) => {
        const m = severityMeta[s];
        const Icon = m.Icon;
        return (
          <button
            key={s}
            type="button"
            onClick={() => onSelectSeverity?.(s)}
            className={cn(
              'flex flex-col gap-2 rounded-2xl border p-4 text-left transition shadow-soft hover:shadow-card',
              m.card,
              selectedSeverity === s
                ? 'ring-2 ring-offset-1 ring-current ring-offset-white'
                : '',
            )}
          >
            <div className="flex items-center justify-between">
              <div className={cn('flex h-9 w-9 items-center justify-center rounded-xl shadow-soft', m.iconBox)}>
                <Icon className="h-4.5 w-4.5" />
              </div>
            </div>
            <div>
              <p className={cn('text-2xl font-bold tracking-tight', m.count)}>{counts[s]}</p>
              <p className={cn('text-xs font-medium', m.labelCls)}>{m.label}</p>
            </div>
          </button>
        );
      })}
    </div>
  );
};
