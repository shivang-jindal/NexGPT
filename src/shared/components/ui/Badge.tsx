import React from 'react';
import { cn } from '@/lib/utils';
import type { AIStatus, RequirementCriticality } from '../../types';

/**
 * Badge visual variants.
 *
 * `severity-*`, `criticality-*` and the bare severity names are accepted
 * because several modules pass computed strings straight through. Unknown
 * values fall back to `default` via `variantClass`.
 */
/**
 * The variant names this component actually renders.
 *
 * Previously the props were typed `BadgeVariant | (string & {})`, which accepts ANY
 * string while giving no autocomplete. A typo compiled silently and fell back to
 * `variantClass.default`, so `variant="emrald"` looked like a working badge and was not.
 * That is also why callers reached for `as any` - they were fighting a type that could
 * not tell them anything.
 *
 * The union is closed now. A value not listed here will not compile, which is the point:
 * the error surfaces at build time instead of as a colour that silently changed.
 */
export type BadgeVariant =
  | 'default'
  | 'info'
  | 'success'
  | 'warning'
  | 'danger'
  | 'muted'
  | 'outline'
  // Both were already in use across the app (AIProvidersPage, SnapCard, SnapFlowPage)
  // but were never listed here or in the map below. The old open union let them
  // compile, and `variantClass['brand']` was `undefined`, so every one of those badges
  // rendered in the `default` tone. These are the tones they were always meant to have:
  // 'brand' for the selected/active item, 'soft' for the quietest possible chip.
  | 'brand'
  | 'soft'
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

  // Emphasis stays within the monochrome rule: no hue is introduced, the difference is
  // fill weight and text brightness. 'brand' is the loudest non-destructive tone so the
  // selected item reads as selected; 'soft' is the quietest so tags recede behind the
  // card's own content.
  brand: 'bg-white/[0.14] text-ink-100 ring-white/[0.22]',
  soft: 'bg-black/20 text-ink-500 ring-white/[0.04]',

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

/**
 * Maps a requirement's criticality to a tone, in one place.
 *
 * Replaces two call sites that both built the string by interpolation:
 * `` variant={`criticality-${r.criticality}` as any} ``. That had two problems. The
 * interpolation widens to `string`, which is why the cast existed; and `criticality` is
 * *optional* on the domain type, so a requirement without one produced the variant
 * `"criticality-undefined"` — not in the map, so it fell through to `default` while the
 * badge rendered an empty label.
 *
 * An absent criticality now maps to `muted` deliberately, and callers can additionally
 * skip rendering the badge entirely — `undefined` is returned so they can do exactly that.
 */
export function criticalityVariant(
  criticality: RequirementCriticality | undefined,
): BadgeVariant | undefined {
  if (!criticality) return undefined;
  switch (criticality) {
    case 'must':
      return 'criticality-must';
    case 'should':
      return 'criticality-should';
    case 'could':
      return 'criticality-could';
    case 'wont':
      return 'criticality-wont';
  }
}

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
  variant?: BadgeVariant;
  size?: BadgeSize;
  /** Semantic severity; takes precedence over `variant`. */
  severity?: BadgeSeverity;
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
  severity: BadgeSeverity;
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
