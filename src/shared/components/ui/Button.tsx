import React from 'react';
import { cn } from '@/lib/utils';
import { Loader2 } from 'lucide-react';

/**
 * Visual variants.
 *
 * The set is intentionally wide: several modules pass a token
 * (`'brand'`, `'surface'`, `'soft'`, …) rather than a fixed enum, so all of them
 * resolve to a real class here instead of silently rendering unstyled.
 */
export type Variant =
  | 'primary'
  | 'secondary'
  | 'ghost'
  | 'danger'
  | 'outline'
  | 'brand'
  | 'surface'
  | 'soft'
  | 'muted'
  | 'info'
  | 'success'
  | 'warning';

type Size = 'sm' | 'md' | 'lg';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  iconOnly?: boolean;
  loading?: boolean;
  leftIcon?: React.ReactNode;
  rightIcon?: React.ReactNode;
}

const variantClass: Record<Variant, string> = {
  primary: 'btn-primary',
  brand: 'btn-primary',
  secondary: 'btn-secondary',
  surface: 'btn-secondary',
  soft: 'btn-ghost',
  muted: 'btn-ghost',
  ghost: 'btn-ghost',
  outline: 'btn-outline',
  danger: 'btn-danger',
  info: 'btn-secondary',
  success: 'btn-secondary',
  warning: 'btn-secondary',
};

const sizeClass: Record<Size, string> = {
  sm: 'btn-sm',
  md: 'btn-md',
  lg: 'btn-lg',
};

const iconOnlySizeClass: Record<Size, string> = {
  sm: 'h-8 w-8 p-0',
  md: 'h-10 w-10 p-0',
  lg: 'h-12 w-12 p-0',
};

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  {
    className,
    variant = 'primary',
    size = 'md',
    iconOnly,
    loading,
    leftIcon,
    rightIcon,
    children,
    disabled,
    ...props
  },
  ref
) {
  return (
    <button
      ref={ref}
      className={cn(
        'btn',
        sizeClass[size],
        variantClass[variant],
        iconOnly && iconOnlySizeClass[size],
        className
      )}
      disabled={disabled || loading}
      {...props}
    >
      {loading && <Loader2 className="animate-spin h-4 w-4" aria-hidden />}
      {!loading && leftIcon ? leftIcon : null}
      {!iconOnly && children ? <span>{children}</span> : null}
      {!iconOnly && !loading && rightIcon ? rightIcon : null}
    </button>
  );
});
