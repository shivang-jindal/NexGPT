import React from 'react';
import { cn } from '@/lib/utils';

export interface SkeletonProps extends React.HTMLAttributes<HTMLDivElement> {
  variant?: 'text' | 'circular' | 'rect';
  width?: string | number;
  height?: string | number;
}

export const Skeleton: React.FC<SkeletonProps> = ({
  className,
  variant = 'rect',
  width,
  height,
  style,
  ...props
}) => {
  const base = variant === 'circular' ? 'rounded-full' : variant === 'text' ? 'rounded-md h-4' : '';
  return (
    <div
      className={cn('skeleton', base, className)}
      style={{
        width: typeof width === 'number' ? `${width}px` : width,
        height: typeof height === 'number' ? `${height}px` : height,
        ...style,
      }}
      {...props}
    />
  );
};

export const SkeletonCard: React.FC<{ rows?: number; className?: string }> = ({
  rows = 3,
  className,
}) => (
  <div className={cn('card p-5 space-y-4', className)}>
    <div className="flex items-center gap-3">
      <Skeleton variant="circular" width={40} height={40} />
      <div className="flex-1 space-y-2">
        <Skeleton className="h-4 w-1/3" />
        <Skeleton className="h-3 w-1/4" />
      </div>
    </div>
    <div className="divider" />
    <div className="space-y-3">
      {Array.from({ length: rows }).map((_, i) => (
        <Skeleton key={i} className="h-4 w-full" />
      ))}
    </div>
  </div>
);

export const SkeletonStat: React.FC<{ className?: string }> = ({ className }) => (
  <div className={cn('card p-5 space-y-3', className)}>
    <div className="flex items-center justify-between">
      <Skeleton className="h-3 w-20" />
      <Skeleton variant="circular" width={32} height={32} />
    </div>
    <Skeleton className="h-8 w-28" />
    <div className="flex items-center gap-2">
      <Skeleton className="h-4 w-16" />
      <Skeleton className="h-3 w-24" />
    </div>
  </div>
);
