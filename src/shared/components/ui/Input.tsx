import React from 'react';
import { cn } from '@/lib/utils';

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  leftAddon?: React.ReactNode;
  rightAddon?: React.ReactNode;
  wrapperClassName?: string;
  /** Floating/leading label rendered above the control. */
  label?: React.ReactNode;
  /** Validation message; switches the control to its error tone. */
  error?: React.ReactNode;
  /** Supplementary hint rendered below the control. */
  hint?: React.ReactNode;
}

const field = (hasError: boolean) =>
  cn(
    'h-10 w-full rounded-xl border bg-surface px-3 text-sm text-ink-900 shadow-soft transition',
    'placeholder:text-ink-600 focus:outline-none focus:ring-2',
    'disabled:cursor-not-allowed disabled:bg-night-900 disabled:text-ink-600',
    hasError
      ? 'border-rose-500/40 focus:border-rose-500 focus:ring-rose-500/[0.15]'
      : 'border-white/10 focus:border-brand-500 focus:ring-brand-500/[0.15]',
  );

const TextInput = React.forwardRef<HTMLInputElement, InputProps>(function Input(
  { className, wrapperClassName, leftAddon, rightAddon, label, error, hint, id, ...props },
  ref,
) {
  const hasError = error != null && error !== false;

  /**
   * Wiring the label to the control.
   *
   * This previously rendered a `<label>` with no `htmlFor` next to an `<input>` with
   * no `id`, so the two were only visually adjacent. A label that is not associated
   * with its control is not a label: clicking it does nothing, and a screen reader has no
   * programmatic relationship to announce.
   *
   * `useId` supplies a stable id per instance. An explicit `id` prop still wins, so a
   * caller needing to point an external `<label htmlFor>` at this field - or a test
   * needing a predictable handle - can supply one.
   */
  const generatedId = React.useId();
  const inputId = id ?? generatedId;
  const messageId = `${inputId}-message`;

  const control =
    leftAddon || rightAddon ? (
      <div
        className={cn(
          'flex items-stretch h-10 w-full rounded-xl border bg-surface shadow-soft transition-colors focus-within:ring-2',
          hasError
            ? 'border-rose-500/40 focus-within:border-rose-500 focus-within:ring-rose-500/[0.15]'
            : 'border-white/10 focus-within:border-brand-500 focus-within:ring-brand-500/[0.15]',
          wrapperClassName,
        )}
      >
        {leftAddon && <div className="flex items-center pl-3 text-ink-600">{leftAddon}</div>}
        <input
          ref={ref}
          id={inputId}
          className={cn(
            'h-full flex-1 bg-transparent px-3 text-sm text-ink-900 placeholder:text-ink-600 focus:outline-none',
            className,
          )}
          aria-invalid={hasError || undefined}
          aria-describedby={error || hint ? messageId : undefined}
          {...props}
        />
        {rightAddon && <div className="flex items-center pr-3 text-ink-600">{rightAddon}</div>}
      </div>
    ) : (
      <input
        ref={ref}
        className={cn(field(hasError), className)}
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

/**
 * Named `Input` (not `TextInput`) so that `import { Input }` keeps working
 * and stack traces / React DevTools read naturally.
 */
export const Input = TextInput;
