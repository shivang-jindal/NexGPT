import React from 'react';
import { cn } from '@/lib/utils';
import { Button } from './Button';
import { Inbox, Sparkles } from 'lucide-react';

export interface EmptyStateAction {
  label: string;
  onClick?: () => void;
  variant?: 'primary' | 'secondary' | 'ghost' | 'outline' | 'danger';
  icon?: React.ReactNode;
}

export interface EmptyStateProps {
  /** Primary heading. `title` is accepted as an alias. */
  heading?: string;
  title?: string;
  /** Supporting copy. `description` is accepted as an alias. */
  subtitle?: string;
  description?: string;
  icon?: React.ReactNode;
  /**
   * Either a ready-made node (rendered as-is) or a descriptor that is
   * rendered through `Button`. Call sites use both forms.
   */
  action?: React.ReactNode | EmptyStateAction;
  secondaryAction?: EmptyStateAction;
  className?: string;
  size?: 'sm' | 'md' | 'lg';
  variant?: 'default' | 'ai';
}

const sizeClass: Record<NonNullable<EmptyStateProps['size']>, string> = {
  sm: 'py-8 px-5',
  md: 'py-12 px-8',
  lg: 'py-16 px-10',
};

const isDescriptor = (a: unknown): a is EmptyStateAction =>
  typeof a === 'object' && a !== null && 'label' in (a as Record<string, unknown>);

export const EmptyState: React.FC<EmptyStateProps> = ({
  heading,
  title,
  subtitle,
  description,
  icon,
  action,
  secondaryAction,
  className,
  size = 'md',
  variant = 'default',
}) => {
  const resolvedHeading = heading ?? title ?? 'Nothing here yet';
  const resolvedSubtitle = subtitle ?? description ?? 'Get started by creating your first item.';
  const IconEl =
    icon ??
    (variant === 'ai' ? (
      <Sparkles className="h-8 w-8" />
    ) : (
      <Inbox className="h-8 w-8" />
    ));

  const primary = isDescriptor(action) ? (
    <Button
      size="sm"
      variant={action.variant ?? 'primary'}
      onClick={action.onClick}
      leftIcon={action.icon}
    >
      {action.label}
    </Button>
  ) : (
    action
  );

  return (
    <div
      className={cn(
        'card flex flex-col items-center justify-center text-center',
        variant === 'ai' && 'bg-gradient-to-b from-brand-50/50 to-transparent from-brand-950/20',
        sizeClass[size],
        className,
      )}
    >
      <div
        className={cn(
          'mb-4 flex h-14 w-14 items-center justify-center rounded-xl2',
          variant === 'ai'
            ? 'bg-brand-100 text-brand-700 bg-brand-900/50 text-brand-200'
            : 'bg-night-800 text-ink-500 bg-ink-800 text-ink-600',
        )}
      >
        {IconEl}
      </div>
      <h3 className="section-title text-lg">{resolvedHeading}</h3>
      {resolvedSubtitle ? <p className="mt-1.5 max-w-md text-sm muted">{resolvedSubtitle}</p> : null}
      {(primary || secondaryAction) && (
        <div className="mt-5 flex items-center gap-2">
          {primary}
          {secondaryAction && (
            <Button
              size="sm"
              variant={secondaryAction.variant ?? 'ghost'}
              onClick={secondaryAction.onClick}
            >
              {secondaryAction.label}
            </Button>
          )}
        </div>
      )}
    </div>
  );
};
