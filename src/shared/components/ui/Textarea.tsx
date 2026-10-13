import React from 'react';
import { cn } from '@/lib/utils';

export interface TextareaProps extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  /** Field label rendered above the control. */
  label?: React.ReactNode;
  /** Validation message; switches the control to its error tone. */
  error?: React.ReactNode;
  /** Supplementary hint rendered below the control. */
  hint?: React.ReactNode;
  wrapperClassName?: string;
}

export const Textarea = React.forwardRef<HTMLTextAreaElement, TextareaProps>(function Textarea(
  { className, wrapperClassName, label, error, hint, id, ...props },
  ref,
) {
  const hasError = error != null && error !== false;

  /**
   * See the note in Input.tsx: the label here was equally unassociated, with no
   * `htmlFor` and no `id` on the control, so clicking it did not focus the textarea.
   */
  const generatedId = React.useId();
  const inputId = id ?? generatedId;
  const messageId = `${inputId}-message`;

  const control = (
    <textarea
      ref={ref}
      id={inputId}
      className={cn(
        'textarea min-h-[80px] w-full rounded-xl border bg-surface px-3 py-2 text-sm text-ink-900 shadow-soft transition',
        'placeholder:text-ink-600 focus:outline-none focus:ring-2',
        'disabled:cursor-not-allowed disabled:bg-night-900 disabled:text-ink-600',
        hasError
          ? 'border-rose-500/40 focus:border-rose-500 focus:ring-rose-500/[0.15]'
          : 'border-white/10 focus:border-brand-500 focus:ring-brand-500/[0.15]',
        className,
      )}
      aria-invalid={hasError || undefined}
      aria-describedby={error || hint ? messageId : undefined}
      {...props}
    />
  );

  if (!label && !error && !hint) return control;

  return (
    <div className={cn('w-full', wrapperClassName)}>
      {label ? (
        <label htmlFor={inputId} className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-ink-500">
          {label}
        </label>
      ) : null}
      {control}
      {error ? (
        <p id={messageId} className="mt-1.5 text-xs font-medium text-rose-300">{error}</p>
      ) : hint ? (
        <p id={messageId} className="mt-1.5 text-xs text-ink-500">{hint}</p>
      ) : null}
    </div>
  );
});
