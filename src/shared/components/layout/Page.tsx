import * as React from 'react';
import { cn } from '../../utils/cn';

/**
 * Shared page chrome for the module screens.
 *
 * Keeps headers, spacing and empty states consistent without every page
 * re-declaring the same Tailwind ladder.
 */

export interface PageHeaderProps {
  eyebrow?: React.ReactNode;
  eyebrowIcon?: React.ReactNode;
  title: React.ReactNode;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  className?: string;
}

export const PageHeader: React.FC<PageHeaderProps> = ({
  eyebrow,
  eyebrowIcon,
  title,
  description,
  actions,
  className,
}) => (
  <header className={cn('mb-6', className)}>
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        {eyebrow ? (
          <div className="inline-flex items-center gap-1.5 rounded-full border border-brand-100 bg-brand-50 px-3 py-1 text-xs font-semibold text-brand-700">
            {eyebrowIcon}
            {eyebrow}
          </div>
        ) : null}
        <h1 className="mt-3 text-2xl font-bold tracking-tight text-ink-900 sm:text-3xl">
          {title}
        </h1>
        {description ? <p className="mt-1.5 max-w-2xl text-sm text-ink-500">{description}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  </header>
);

export const PageBody: React.FC<{ children: React.ReactNode; className?: string }> = ({
  children,
  className,
}) => (
  <div className={cn('mx-auto w-full max-w-7xl px-4 py-6 sm:px-6 lg:px-8 lg:py-8', className)}>
    {children}
  </div>
);

/** Bordered panel used for forms, tables and side-by-side layouts. */
export const Panel: React.FC<{
  title?: React.ReactNode;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  bodyClassName?: string;
}> = ({ title, description, actions, children, className, bodyClassName }) => (
  <section className={cn('card overflow-hidden', className)}>
    {title || actions ? (
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 px-5 py-4">
        <div className="min-w-0">
          {title ? <h2 className="section-title">{title}</h2> : null}
          {description ? <p className="mt-0.5 text-sm text-ink-500">{description}</p> : null}
        </div>
        {actions ? <div className="flex items-center gap-2">{actions}</div> : null}
      </div>
    ) : null}
    <div className={cn('p-5', bodyClassName)}>{children}</div>
  </section>
);

/** Neutral placeholder used where a list is empty. */
export const Empty: React.FC<{
  title: string;
  description?: React.ReactNode;
  icon?: React.ReactNode;
  action?: React.ReactNode;
}> = ({ title, description, icon, action }) => (
  <div className="flex flex-col items-center justify-center gap-2 rounded-xl2 border border-dashed border-white/10 bg-surface-soft px-6 py-12 text-center">
    {icon ? <div className="text-ink-600">{icon}</div> : null}
    <p className="font-display text-base font-semibold text-ink-900">{title}</p>
    {description ? <p className="max-w-md text-sm text-ink-500">{description}</p> : null}
    {action ? <div className="mt-3">{action}</div> : null}
  </div>
);

/** Label/value row used by detail panels. */
export const Detail: React.FC<{ label: React.ReactNode; children: React.ReactNode }> = ({
  label,
  children,
}) => (
  <div className="min-w-0">
    <dt className="text-[11px] font-semibold uppercase tracking-wider text-ink-500">{label}</dt>
    <dd className="mt-0.5 text-sm text-ink-900">{children}</dd>
  </div>
);
