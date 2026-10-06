import React from 'react';
import { cn } from '@/lib/utils';
import type { AIStatus } from '../../types';

/**
 * Badge visual variants.
 *
 * `severity-*`, `criticality-*` and the bare severity names are accepted
 * because several modules pass computed strings straight through. Unknown
 * values fall back to `default` via `variantClass`.
 */
export type BadgeVariant =
  | 'default'
  | 'info'
  | 'success'
  | 'warning'
  | 'danger'
  | 'muted'
  | 'outline'
  | 'low'
  | 'medium'
  | 'high'
  | 'critical'
  | 'severity-low'
  | 'severity-medium'
  | 'severity-high'
  | 'severity-critical'
  | 'criticality-must'
  | 'criticality-should'
  | 'criticality-could'
  | 'criticality-wont';

export type BadgeSize = 'sm' | 'md';

export type BadgeSeverity =
  | 'info'
  | 'low'
  | 'medium'
  | 'high'
  | 'critical'
  | 'warning';

const sizeClass: Record<BadgeSize, string> = {
  sm: 'px-2 py-0.5 text-[10px] gap-1',
  md: 'px-2.5 py-0.5 text-xs gap-1.5',
};

/**
 * Tone table keyed by every accepted variant string.
 *
 * Monochrome on purpose. Severity is communicated by fill weight, text
 * brightness and the leading dot — not by hue — so a dense table of badges
 * reads as one calm system instead of a colour key. Only genuinely destructive
 * states (`danger`, `critical`, `must`) keep red, because that is the one place
 * where a colour cue carries real meaning.
 */
const variantClass: Record<BadgeVariant, string> = {
  default: 'bg-white/[0.06] text-ink-700 ring-white/[0.08]',
  muted: 'bg-black/25 text-ink-500 ring-white/[0.05]',
  outline: 'bg-transparent text-ink-500 ring-white/[0.12]',
  info: 'bg-white/[0.06] text-ink-700 ring-white/[0.08]',
  success: 'bg-white/[0.06] text-ink-700 ring-white/[0.08]',
  warning: 'bg-white/[0.09] text-ink-600 ring-white/[0.12]',
  danger: 'bg-rose-500/15 text-rose-300 ring-rose-500/30',

  low: 'bg-black/25 text-ink-500 ring-white/[0.05]',
  medium: 'bg-white/[0.09] text-ink-600 ring-white/[0.12]',
  high: 'bg-rose-500/12 text-rose-200 ring-rose-500/25',
  critical: 'bg-rose-500/20 text-rose-200 ring-rose-500/40',

  'severity-low': 'bg-black/25 text-ink-500 ring-white/[0.05]',
  'severity-medium': 'bg-white/[0.09] text-ink-600 ring-white/[0.12]',
  'severity-high': 'bg-rose-500/12 text-rose-200 ring-rose-500/25',
  'severity-critical': 'bg-rose-500/20 text-rose-200 ring-rose-500/40',

  'criticality-must': 'bg-rose-500/20 text-rose-200 ring-rose-500/40',
  'criticality-should': 'bg-white/[0.09] text-ink-600 ring-white/[0.12]',
  'criticality-could': 'bg-white/[0.06] text-ink-600 ring-white/[0.08]',
  'criticality-wont': 'bg-black/25 text-ink-500 ring-white/[0.05]',
};

/** Tone table for the semantic `severity` prop. */
const severityTone: Record<BadgeSeverity, BadgeVariant> = {
  info: 'info',
  warning: 'warning',
  low: 'severity-low',
  medium: 'severity-medium',
  high: 'severity-high',
  critical: 'severity-critical',
};

/** Tone table for the semantic `aiStatus` prop. */
const aiTone: Record<AIStatus, BadgeVariant> = {
  CONFIRMED: 'success',
  INFERRED: 'warning',
  UNCERTAIN: 'danger',
  REJECTED: 'danger',
  NEEDS_REVIEW: 'warning',
  ERROR: 'danger',
};

const aiLabel: Record<AIStatus, string> = {
  CONFIRMED: 'Confirmed',
  INFERRED: 'Inferred',
  UNCERTAIN: 'Uncertain',
  REJECTED: 'Rejected',
  NEEDS_REVIEW: 'Review',
  ERROR: 'Error',
};

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  variant?: BadgeVariant | (string & {});
  size?: BadgeSize;
  /** Semantic severity; takes precedence over `variant`. */
  severity?: BadgeSeverity | (string & {});
  /** Semantic AI provenance; takes precedence over `variant`. */
  aiStatus?: AIStatus;
  /** Renders a leading status dot. */
  dot?: boolean;
  /** Accepted for call-site compatibility; the dot is always rendered. */
  withAIIcon?: boolean;
}

const Dot: React.FC<{ className?: string }> = ({ className }) => (
  <span className={cn('h-1.5 w-1.5 shrink-0 rounded-full bg-current opacity-80', className)} />
);

export const Badge: React.FC<BadgeProps> = ({
  className,
  children,
  variant,
  size = 'md',
  severity,
  aiStatus,
  dot,
  withAIIcon,
  ...props
}) => {
  const tone: BadgeVariant =
    (aiStatus && aiTone[aiStatus]) ||
    (severity && severityTone[severity as BadgeSeverity]) ||
    ((variant as BadgeVariant) ?? 'default');

  const showDot = dot ?? withAIIcon ?? severity != null;

  return (
    <span
      className={cn(
        'badge inline-flex items-center rounded-full font-medium ring-1 ring-inset',
        sizeClass[size],
        variantClass[tone] ?? variantClass.default,
        className,
      )}
      {...props}
    >
      {showDot ? <Dot /> : null}
      {children}
    </span>
  );
};

/* ------------------------------------------------------------------ */
/* Convenience wrappers                                                */
/* ------------------------------------------------------------------ */

const severityLabels: Record<BadgeSeverity, string> = {
  info: 'Info',
  warning: 'Warning',
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  critical: 'Critical',
};

export const SeverityBadge: React.FC<{
  severity: BadgeSeverity | (string & {});
  className?: string;
  size?: BadgeSize;
}> = ({ severity, className, size }) => (
  <Badge severity={severity} size={size} className={className}>
    {severityLabels[severity as BadgeSeverity] ?? severity}
  </Badge>
);

export const PriorityBadge: React.FC<{
  priority: 'low' | 'medium' | 'high' | 'critical';
  className?: string;
  size?: BadgeSize;
}> = ({ priority, className, size }) => (
  <Badge severity={priority} size={size} className={className}>
    {priority.charAt(0).toUpperCase() + priority.slice(1)}
  </Badge>
);

export type LegacyStatus =
  | 'open'
  | 'triaged'
  | 'resolved'
  | 'todo'
  | 'in_progress'
  | 'done'
  | 'blocked';

const statusTone: Record<LegacyStatus, BadgeVariant> = {
  open: 'danger',
  triaged: 'warning',
  resolved: 'success',
  todo: 'muted',
  in_progress: 'info',
  done: 'success',
  blocked: 'danger',
};

const statusLabels: Record<LegacyStatus, string> = {
  open: 'Open',
  triaged: 'Triaged',
  resolved: 'Resolved',
  todo: 'To-do',
  in_progress: 'In progress',
  done: 'Done',
  blocked: 'Blocked',
};

export const StatusBadge: React.FC<{
  status: LegacyStatus;
  className?: string;
  size?: BadgeSize;
}> = ({ status, className, size }) => (
  <Badge variant={statusTone[status] ?? 'default'} size={size} className={className}>
    {statusLabels[status] ?? status}
  </Badge>
);

export const AIBadge: React.FC<{
  status: AIStatus;
  className?: string;
  size?: BadgeSize;
}> = ({ status, className, size }) => (
  <Badge aiStatus={status} size={size} className={className}>
    {aiLabel[status] ?? status}
  </Badge>
);
