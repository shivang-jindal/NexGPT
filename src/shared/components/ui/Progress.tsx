import React from 'react';
import { cn } from '@/lib/utils';

/**
 * Exported so callers are not cast through `as any`.
 *
 * `AIMetaDrawer` was passing 'emerald' / 'amber' / 'rose', which are not members of
 * this union. `variantClass[variant]` was therefore `undefined`, `cn()` dropped it, and
 * the fill rendered with no background at all - an invisible progress bar in the 65-84%
 * band. The `as any` is what let that compile.
 */
export type ProgressVariant =
  | 'default'
  | 'brand'
  | 'success'
  | 'warning'
  | 'danger'
  // The names callers actually reach for, kept rather than forcing a rename.
  | 'emerald'
  | 'amber'
  | 'rose';

type Variant = ProgressVariant;

const variantClass: Record<ProgressVariant, string> = {
  // Two background classes on one value is a conflict, not a fallback: Tailwind emits
  // both and the later one in the stylesheet wins, so the author had no idea which
  // colour actually rendered.
  default: 'bg-ink-700',
  brand: 'bg-brand-500',
  success: 'bg-emerald-500',
  warning: 'bg-amber-500',
  danger: 'bg-rose-500',
  // Aliases for the three above, so both spellings produce the same colour.
  emerald: 'bg-emerald-500',
  amber: 'bg-amber-500',
  rose: 'bg-rose-500',
};

export interface ProgressProps extends React.HTMLAttributes<HTMLDivElement> {
  value?: number;
  max?: number;
  variant?: Variant;
  showLabel?: boolean;
  size?: 'sm' | 'md' | 'lg';
}

const sizeClass: Record<NonNullable<ProgressProps['size']>, string> = {
  sm: 'h-1.5',
  md: 'h-2.5',
  lg: 'h-3.5',
};

export const Progress: React.FC<ProgressProps> = ({
  value = 0,
  max = 100,
  variant = 'brand',
  showLabel,
  size = 'md',
  className,
  ...props
}) => {
  const pct = Math.min(100, Math.max(0, (value / max) * 100));
  return (
    <div className={cn('w-full', className)} {...props}>
      <div
        className={cn(
          'relative w-full rounded-full overflow-hidden bg-night-800 bg-ink-800',
          sizeClass[size]
        )}
        role="progressbar"
        aria-valuenow={Math.round(pct)}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        <div
          className={cn('h-full rounded-full transition-all duration-500', variantClass[variant])}
          style={{ width: `${pct}%` }}
        />
      </div>
      {showLabel && (
        <div className="mt-1 text-xs text-right muted">{Math.round(pct)}%</div>
      )}
    </div>
  );
};
