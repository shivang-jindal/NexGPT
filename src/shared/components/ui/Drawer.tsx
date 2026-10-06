import React, { useEffect } from 'react';
import { cn } from '@/lib/utils';
import { X } from 'lucide-react';

type Side = 'left' | 'right' | 'top' | 'bottom';

export interface DrawerProps {
  open: boolean;
  onClose: () => void;
  children?: React.ReactNode;
  title?: React.ReactNode;
  /** Supporting copy in the header. `subtitle` is accepted as an alias. */
  description?: React.ReactNode;
  subtitle?: React.ReactNode;
  footer?: React.ReactNode;
  side?: Side;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
  closeOnBackdrop?: boolean;
  closeOnEsc?: boolean;
}

const sideTranslate: Record<Side, string> = {
  left: '-translate-x-full',
  right: 'translate-x-full',
  top: '-translate-y-full',
  bottom: 'translate-y-full',
};

const sideClass: Record<Side, string> = {
  left: 'left-0 top-0 h-full w-full sm:w-[380px] rounded-r-xl2 border-r',
  right: 'right-0 top-0 h-full w-full sm:w-[420px] rounded-l-xl2 border-l',
  top: 'top-0 left-0 w-full h-[60vh] rounded-b-xl2 border-b',
  bottom: 'bottom-0 left-0 w-full h-[70vh] rounded-t-xl2 border-t',
};

const sizeWidth: Record<NonNullable<DrawerProps['size']>, string> = {
  sm: 'sm:!w-[320px]',
  md: 'sm:!w-[420px]',
  lg: 'sm:!w-[560px]',
};

export const Drawer: React.FC<DrawerProps> = ({
  open,
  onClose,
  children,
  title,
  description,
  subtitle,
  footer,
  side = 'right',
  size = 'md',
  className,
  closeOnBackdrop = true,
  closeOnEsc = true,
}) => {
  const horizontal = side === 'left' || side === 'right';
  const resolvedDescription = description ?? subtitle;

  useEffect(() => {
    if (!open || !closeOnEsc) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [open, closeOnEsc, onClose]);

  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, [open]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[80] animate-fade-in">
      <div
        className="absolute inset-0 bg-ink-950/40 backdrop-blur-sm"
        onClick={() => closeOnBackdrop && onClose()}
        aria-hidden
      />
      <div
        role="dialog"
        aria-modal="true"
        className={cn(
          'absolute fixed z-10 border border-panel-border bg-panel shadow-pop transition-transform duration-300',
          'data-[closed=false]:transform-none data-[closed=true]:' + sideTranslate[side],
          sideClass[side],
          horizontal && sizeWidth[size],
          className
        )}
        data-closed={false}
      >
        <div className="flex h-full flex-col">
          {(title || resolvedDescription) && (
            <div className="flex items-start justify-between gap-4 p-5 border-b border-white/10 border-ink-800">
              <div className="min-w-0 flex-1">
                {title && (
                  <div className="font-display font-bold text-lg text-ink-900">
                    {title}
                  </div>
                )}
                {resolvedDescription && (
                  <div className="mt-1 text-sm muted">{resolvedDescription}</div>
                )}
              </div>
              <button
                type="button"
                className="shrink-0 btn-icon btn-icon-sm text-ink-600 hover:bg-night-800 hover:text-ink-700 text-ink-500 hover:bg-ink-800 hover:text-ink-700 transition-colors"
                onClick={onClose}
                aria-label="Close"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          )}
          <div className="flex-1 overflow-y-auto thin-scrollbar p-5">{children}</div>
          {footer && (
            <div className="border-t border-white/10 border-ink-800 p-5">{footer}</div>
          )}
        </div>
      </div>
    </div>
  );
};
