import React from 'react';
import { cn } from '@/lib/utils';

type Variant = 'default' | 'brand' | 'success' | 'warning' | 'danger';

const variantClass: Record<Variant, string> = {
  default: 'bg-ink-200 bg-ink-700',
  brand: 'bg-brand-500',
  success: 'bg-white/[0.10]',
  warning: 'bg-white/[0.10]',
  danger: 'bg-rose-500',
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
