import React from 'react';
import { cn } from '@/lib/utils';
import { X } from 'lucide-react';

type Variant = 'default' | 'brand' | 'success' | 'warning' | 'danger' | 'info' | 'surface' | 'ghost' | 'muted';

/**
 * Chip tones.
 *
 * Achromatic by design: state is carried by fill weight and text brightness, not
 * hue, so a screen full of chips reads as one system. Only `danger` keeps a
 * red, because "this is destructive" is worth a colour cue.
 */
const variantClass: Record<Variant, string> = {
  default: 'bg-panel-raised text-ink-700 ring-1 ring-inset ring-white/[0.06]',
  brand: 'bg-brand-800 text-ink-50 ring-1 ring-inset ring-white/20',
  success: 'bg-panel-raised text-ink-700 ring-1 ring-inset ring-white/[0.06]',
  warning: 'bg-panel-raised text-ink-600 ring-1 ring-inset ring-white/[0.08]',
  danger: 'bg-rose-500/15 text-rose-300 ring-1 ring-inset ring-rose-500/30',
  info: 'bg-panel-raised text-ink-600 ring-1 ring-inset ring-white/[0.08]',
  surface: 'bg-white/[0.05] text-ink-600 ring-1 ring-inset ring-white/10',
  ghost: 'bg-transparent text-ink-500 hover:bg-white/[0.06] hover:text-ink-700',
  muted: 'bg-black/30 text-ink-500 ring-1 ring-inset ring-white/[0.05]',
};

export interface ChipProps {
  variant?: Variant;
  size?: 'sm' | 'md';
  onRemove?: () => void;
  iconLeft?: React.ReactNode;
  className?: string;
  children?: React.ReactNode;
  onClick?: () => void;
}

export const Chip: React.FC<ChipProps> = ({
  variant = 'default',
  size = 'md',
  onRemove,
  iconLeft,
  className,
  children,
  onClick,
}) => {
  const tone = cn(
    'chip',
    variantClass[variant],
    size === 'sm' && 'h-5 text-[11px] px-2',
    className,
  );

  const body = (
    <>
      {iconLeft}
      {children && <span>{children}</span>}
    </>
  );

  /*
   * A clickable chip is a button, and must be a real one.
   *
   * This rendered `<span onClick>`, which is invisible to the keyboard: not focusable, no
   * role, and Enter/Space did nothing. A chip you can only reach with a mouse is not a
   * control at all.
   *
   * The one case that cannot be a `<button>` is `onClick` *and* `onRemove` together —
   * nesting a button inside a button is invalid HTML and screen readers announce only the
   * outer one, hiding the remove control. There the container stays a span and only the
   * remove control is focusable, which is the lesser of the two problems.
   */
  if (onRemove && onClick) {
    return (
      <span className={cn(tone, 'cursor-pointer')} onClick={onClick}>
        {body}
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onRemove();
          }}
          className="opacity-70 hover:opacity-100 -mr-0.5"
          aria-label="Remove"
        >
          <X className="h-3 w-3" />
        </button>
      </span>
    );
  }

  if (onRemove) {
    return (
      <span className={tone}>
        {body}
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onRemove();
          }}
          className="opacity-70 hover:opacity-100 -mr-0.5"
          aria-label="Remove"
        >
          <X className="h-3 w-3" />
        </button>
      </span>
    );
  }

  if (onClick) {
    return (
      <button type="button" onClick={onClick} className={cn(tone, 'cursor-pointer')}>
        {body}
      </button>
    );
  }

  return <span className={tone}>{body}</span>;
};
