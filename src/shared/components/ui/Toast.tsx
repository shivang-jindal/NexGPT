import React from 'react';
import { cn } from '@/lib/utils';
import { Button } from './Button';
import { CheckCircle2, AlertCircle, Info, X, AlertTriangle, Undo2 } from 'lucide-react';
import { useWorkOSStore } from '@/shared/store/useWorkOSStore';
import { uid } from '@/shared/utils/id';
import type { Toast as ToastRecord } from '@/shared/types';

/** The persisted toast shape. */
export type ToastData = ToastRecord;

const kindStyles: Record<NonNullable<ToastRecord['kind']>, string> = {
  info: 'border-white/[0.08]',
  success: 'border-white/[0.08]',
  error: 'border-rose-500/35',
  warning: 'border-white/[0.12]',
};

const KindIcon: React.FC<{ kind?: ToastRecord['kind']; className?: string }> = ({
  kind = 'info',
  className,
}) => {
  if (kind === 'success')
    return <CheckCircle2 className={cn('h-5 w-5 text-ink-500', className)} />;
  if (kind === 'error') return <AlertCircle className={cn('h-5 w-5 text-rose-300', className)} />;
  if (kind === 'warning')
    return <AlertTriangle className={cn('h-5 w-5 text-ink-700', className)} />;
  return <Info className={cn('h-5 w-5 text-brand-500', className)} />;
};

export const ToastItem: React.FC<{ toast: ToastRecord; index: number }> = ({ toast, index }) => {
  const dismissToast = useWorkOSStore((s) => s.dismissToast);
  const undoToast = useWorkOSStore((s) => s.undoToast);

  return (
    <div
      role="status"
      style={{ animationDelay: `${index * 40}ms` }}
      className={cn(
        'animate-slide-up pointer-events-auto relative w-full max-w-sm overflow-hidden rounded-xl2 border bg-surface p-4 shadow-pop',
        kindStyles[toast.kind] ?? kindStyles.info,
      )}
    >
      <div className="flex items-start gap-3">
        <KindIcon kind={toast.kind} className="mt-0.5 shrink-0" />
        <div className="min-w-0 flex-1">
          <div className="text-sm font-semibold text-ink-900">{toast.title}</div>
          {toast.body && <div className="mt-0.5 text-sm text-ink-500">{toast.body}</div>}
          {toast.undoAction && (
            <div className="mt-2.5">
              <Button
                size="sm"
                variant="secondary"
                leftIcon={<Undo2 className="h-3.5 w-3.5" />}
                onClick={() => undoToast(toast.id)}
              >
                Undo
              </Button>
            </div>
          )}
        </div>
        <button
          type="button"
          className="shrink-0 btn-icon btn-icon-sm text-ink-600 transition-colors hover:bg-night-800 hover:text-ink-700"
          onClick={() => dismissToast(toast.id)}
          aria-label="Dismiss"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
};

/** Toast host. Renders nothing on its own; mount {@link ToastViewport}. */
export const ToastProvider: React.FC<{ children?: React.ReactNode }> = ({ children }) => (
  <>{children}</>
);

export const ToastViewport: React.FC = () => {
  const toasts = useWorkOSStore((s) => s.toasts);
  if (toasts.length === 0) return null;

  return (
    <div className="pointer-events-none fixed bottom-0 right-0 z-[100] flex w-full flex-col gap-3 p-4 sm:bottom-4 sm:right-4 sm:p-0 sm:max-w-sm">
      {toasts.map((t, i) => (
        <ToastItem key={t.id} toast={t} index={i} />
      ))}
    </div>
  );
};

/* ------------------------------------------------------------------ */
/* Imperative API                                                      */
/* ------------------------------------------------------------------ */

export interface ToastSpec {
  title: string;
  /** Supporting copy. `body` is accepted as an alias. */
  description?: string;
  body?: string;
  variant?: 'info' | 'success' | 'error' | 'warning';
  /** Optional inline action rendered as an "Undo" button. */
  action?: { label: string; onClick: () => void };
  durationMs?: number;
}

/** Maps the UI-facing `variant` names onto the store's `kind`. */
const variantToKind: Record<NonNullable<ToastSpec['variant']>, ToastRecord['kind']> = {
  info: 'info',
  success: 'success',
  error: 'error',
  warning: 'warning',
};

/**
 * Fire-and-forget toasts for code that cannot call hooks.
 *
 * All rendering and dismissal still goes through the store, so this is a thin
 * façade rather than a second toast system.
 */
export const Toast = {
  show(spec: ToastSpec): ToastRecord {
    const id = uid();
    useWorkOSStore.getState().pushToast({
      id,
      kind: variantToKind[spec.variant ?? 'info'],
      title: spec.title,
      body: spec.description ?? spec.body,
      undoAction: spec.action
        ? () => {
            spec.action!.onClick();
            useWorkOSStore.getState().dismissToast(id);
          }
        : undefined,
    });

    const duration = spec.durationMs ?? (spec.variant === 'error' ? 7000 : 4000);
    if (duration > 0 && typeof window !== 'undefined') {
      window.setTimeout(() => useWorkOSStore.getState().dismissToast(id), duration);
    }
    return { id, kind: variantToKind[spec.variant ?? 'info'], title: spec.title };
  },

  success: (title: string, description?: string) => Toast.show({ title, description, variant: 'success' }),
  error: (title: string, description?: string) => Toast.show({ title, description, variant: 'error' }),
  info: (title: string, description?: string) => Toast.show({ title, description, variant: 'info' }),
  warning: (title: string, description?: string) => Toast.show({ title, description, variant: 'warning' }),
};
