import React from 'react';
import { cn } from '@/lib/utils';

export const Card = React.forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement>>(
  function Card({ className, ...props }, ref) {
    return <div ref={ref} className={cn('card', className)} {...props} />;
  }
);

export const CardHeader = React.forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement>>(
  function CardHeader({ className, ...props }, ref) {
    return <div ref={ref} className={cn('p-5 pb-0', className)} {...props} />;
  }
);

export const CardTitle = React.forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement>>(
  function CardTitle({ className, ...props }, ref) {
    return (
      <div
        ref={ref}
        className={cn('font-display font-bold text-lg text-ink-900', className)}
        {...props}
      />
    );
  }
);

export const CardDescription = React.forwardRef<
  HTMLDivElement,
  React.HTMLAttributes<HTMLDivElement>
>(function CardDescription({ className, ...props }, ref) {
  return (
    <div
      ref={ref}
      className={cn('text-sm mt-1 text-ink-500 text-ink-600', className)}
      {...props}
    />
  );
});

export const CardContent = React.forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement>>(
  function CardContent({ className, ...props }, ref) {
    return <div ref={ref} className={cn('p-5', className)} {...props} />;
  }
);

export const CardFooter = React.forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement>>(
  function CardFooter({ className, ...props }, ref) {
    return (
      <div
        ref={ref}
        className={cn('p-5 pt-0 flex items-center justify-between', className)}
        {...props}
      />
    );
  }
);

export interface StatCardProps extends React.HTMLAttributes<HTMLDivElement> {
  label: React.ReactNode;
  value: React.ReactNode;
  hint?: React.ReactNode;
  icon?: React.ReactNode;
  /** Visual accent applied to the icon well. */
  tone?: 'default' | 'info' | 'success' | 'warning' | 'danger';
}

const statTone: Record<NonNullable<StatCardProps['tone']>, string> = {
  default: 'bg-night-800 text-ink-600',
  info: 'bg-white/[0.10] text-ink-500',
  success: 'bg-white/[0.10] text-ink-500',
  warning: 'bg-white/[0.08] text-ink-700',
  danger: 'bg-rose-500/[0.12] text-rose-300',
};

/** Compact metric tile used across the dashboard-style headers. */
export const StatCard: React.FC<StatCardProps> = ({
  label,
  value,
  hint,
  icon,
  tone = 'default',
  className,
  ...props
}) => (
  <div className={cn('card p-5', className)} {...props}>
    <div className="flex items-start justify-between gap-3">
      <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-500">{label}</p>
      {icon ? (
        <span className={cn('flex h-8 w-8 items-center justify-center rounded-lg', statTone[tone])}>
          {icon}
        </span>
      ) : null}
    </div>
    <p className="mt-2 font-display text-2xl font-bold tracking-tight text-ink-900">{value}</p>
    {hint ? <p className="mt-1 text-xs text-ink-500">{hint}</p> : null}
  </div>
);
