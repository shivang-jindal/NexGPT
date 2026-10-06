import * as React from 'react';
import { useWorkOSStore } from '@/shared/store/useWorkOSStore';

export const ToastRegion: React.FC = () => {
  const { toasts, dismissToast } = useWorkOSStore();

  return (
    <div className="pointer-events-none fixed bottom-4 right-4 z-50 flex w-full max-w-sm flex-col gap-2">
      {toasts.map((t: any) => (
        <div
          key={t.id}
          className="pointer-events-auto rounded-xl border border-white/10 bg-surface p-4 shadow-card"
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-sm font-semibold text-ink-900">{t.title}</p>
              {t.body && <p className="mt-1 text-sm text-ink-600">{t.body}</p>}
            </div>
            <button
              className="text-xs text-ink-500 hover:text-ink-700"
              onClick={() => dismissToast(t.id)}
            >
              Close
            </button>
          </div>
        </div>
      ))}
    </div>
  );
};
