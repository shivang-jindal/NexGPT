import React from 'react';
import { cn } from '@/lib/utils';
import { User } from 'lucide-react';

type Size = 'xs' | 'sm' | 'md' | 'lg' | 'xl';

const sizeClass: Record<Size, string> = {
  xs: 'h-6 w-6 text-[10px]',
  sm: 'h-8 w-8 text-xs',
  md: 'h-10 w-10 text-sm',
  lg: 'h-12 w-12 text-base',
  xl: 'h-16 w-16 text-lg',
};

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return parts[0][0]?.toUpperCase() ?? '?';
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

const fallbackColors = [
  'bg-brand-100 text-brand-700',
  'bg-white/[0.10] text-ink-500',
  'bg-white/[0.10] text-ink-700',
  'bg-white/[0.10] text-ink-500',
  'bg-rose-500/[0.18] text-rose-300',
  'bg-white/[0.10] text-ink-500',
];

function colorFor(str: string): string {
  let sum = 0;
  for (let i = 0; i < str.length; i++) sum += str.charCodeAt(i);
  return fallbackColors[sum % fallbackColors.length];
}

export interface AvatarProps {
  src?: string;
  name?: string;
  size?: Size;
  fallback?: React.ReactNode;
  className?: string;
  alt?: string;
  ring?: boolean;
}

export const Avatar: React.FC<AvatarProps> = ({
  src,
  name = 'User',
  size = 'md',
  fallback,
  className,
  alt,
  ring,
}) => {
  const [err, setErr] = React.useState(false);
  return (
    <span
      className={cn(
        'inline-flex items-center justify-center rounded-full font-semibold overflow-hidden bg-night-800 bg-ink-800',
        sizeClass[size],
        ring && 'ring-2 ring-white ring-ink-900',
        className
      )}
    >
      {src && !err ? (
        <img
          src={src}
          alt={alt ?? name}
          className="h-full w-full object-cover"
          onError={() => setErr(true)}
        />
      ) : fallback ? (
        fallback
      ) : (
        <span className={cn('flex h-full w-full items-center justify-center', colorFor(name))}>
          {name ? getInitials(name) : <User className="h-1/2 w-1/2" />}
        </span>
      )}
    </span>
  );
};

export interface AvatarGroupProps {
  users: Array<{ name?: string; src?: string }>;
  size?: Size;
  max?: number;
  className?: string;
}

export const AvatarGroup: React.FC<AvatarGroupProps> = ({
  users,
  size = 'sm',
  max = 4,
  className,
}) => {
  const shown = users.slice(0, max);
  const overflow = users.length - shown.length;
  return (
    <div className={cn('flex items-center -space-x-2', className)}>
      {shown.map((u, i) => (
        <Avatar key={i} {...u} size={size} ring />
      ))}
      {overflow > 0 && (
        <span
          className={cn(
            'inline-flex items-center justify-center rounded-full font-semibold bg-night-800 text-ink-600 ring-2 ring-white bg-ink-800 text-ink-600 ring-ink-900',
            sizeClass[size]
          )}
        >
          +{overflow}
        </span>
      )}
    </div>
  );
};
