import React, { useEffect } from 'react';
import { useFocusTrap } from '@/shared/hooks/useFocusTrap';
import { cn } from '@/lib/utils';
import { X } from 'lucide-react';
import { Button } from './Button';

export interface ModalProps {
  open: boolean;
  onClose: () => void;
  children?: React.ReactNode;
  /** Render-prop body, used by callers that build content lazily. */
  renderBody?: () => React.ReactNode;
  title?: React.ReactNode;
  /** Supporting copy in the header. `subtitle` is accepted as an alias. */
  description?: React.ReactNode;
  subtitle?: React.ReactNode;
  footer?: React.ReactNode;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
  closeOnBackdrop?: boolean;
  closeOnEsc?: boolean;

  /* --- confirmation-dialog API ---------------------------------- */
  /** Hides the header close button (paired with explicit footer actions). */
  hideCloseButton?: boolean;
  confirmText?: string;
  cancelText?: string;
  onConfirm?: () => void;
  /** Tints the confirm button. */
  variant?: 'primary' | 'brand' | 'danger' | 'secondary' | 'outline' | 'ghost';
}

const sizeClass: Record<NonNullable<ModalProps['size']>, string> = {
  sm: 'max-w-sm',
  md: 'max-w-lg',
  lg: 'max-w-2xl',
  xl: 'max-w-4xl',
};

export const Modal: React.FC<ModalProps> = ({
  open,
  onClose,
  children,
  renderBody,
  title,
  description,
  subtitle,
  footer,
  size = 'md',
  className,
  closeOnBackdrop = true,
  closeOnEsc = true,
  hideCloseButton,
  confirmText,
  cancelText = 'Cancel',
  onConfirm,
  variant = 'primary',
}) => {
  const resolvedDescription = description ?? subtitle;
  const body = renderBody ? renderBody() : children;

  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, [open]);

  /**
   * Focus containment.
   *
   * The hook owns the Escape key, so it is given `closeOnEsc ? onClose : undefined`
   * rather than being layered on top of the separate `window` listener this component
   * used to register — two listeners meant `onClose` could run twice per keypress.
   */
  const panelRef = useFocusTrap<HTMLDivElement>(open, closeOnEsc ? onClose : undefined);

  if (!open) return null;

  /** Default footer for confirmation usage. */
  const resolvedFooter =
    footer ??
    (onConfirm ? (
      <>
        <Button variant="ghost" onClick={onClose}>
          {cancelText}
        </Button>
        <Button variant={variant === 'danger' ? 'danger' : 'primary'} onClick={onConfirm}>
          {confirmText ?? 'Confirm'}
        </Button>
      </>
    ) : undefined);

  return (
    <div className="fixed inset-0 z-[90] flex items-center justify-center p-4 animate-fade-in">
      <div
        className="absolute inset-0 bg-black/70 backdrop-blur-sm"
        onClick={() => closeOnBackdrop && onClose()}
        aria-hidden
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        className={cn(
          'animate-pop relative z-10 w-full rounded-xl2 border border-panel-border bg-panel shadow-pop',
          sizeClass[size],
          className,
        )}
      >
        {(title || resolvedDescription) && (
          <div className="flex items-start justify-between gap-4 border-b border-white/10 p-5 border-ink-800">
            <div className="min-w-0">
              {title && (
                <div className="font-display text-lg font-bold text-ink-900">
                  {title}
                </div>
              )}
              {resolvedDescription && <div className="mt-1 text-sm muted">{resolvedDescription}</div>}
            </div>
            {!hideCloseButton && (
              <button
                type="button"
                className="shrink-0 btn-icon btn-icon-sm text-ink-600 transition-colors hover:bg-night-800 hover:text-ink-700 text-ink-500 hover:bg-ink-800 hover:text-ink-700"
                onClick={onClose}
                aria-label="Close"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
        )}
        <div className="p-5">{body}</div>
        {resolvedFooter && (
          <div className="flex items-center justify-end gap-2 p-5 pt-0">{resolvedFooter}</div>
        )}
      </div>
    </div>
  );
};
