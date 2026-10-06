import { useState } from 'react';
import { Camera, X, Sparkles, Loader2 } from 'lucide-react';
import { Modal } from '@/shared/components/Modal';
import { Button } from '@/shared/components/Button';
import { Input } from '@/shared/components/Input';
import { Badge } from '@/shared/components/Badge';
import { cn } from '@/shared/utils/cn';
import type { CreateSnapshotInput } from './types';

interface TakeSnapshotModalProps {
  open: boolean;
  onClose: () => void;
  onSubmit: (input: CreateSnapshotInput) => void;
  currentTaskCount?: number;
  currentRequirementCount?: number;
  currentCaptureCount?: number;
  loading?: boolean;
  projectName?: string;
}

export default function TakeSnapshotModal({
  open,
  onClose,
  onSubmit,
  currentTaskCount = 0,
  currentRequirementCount = 0,
  currentCaptureCount = 0,
  loading = false,
  projectName,
}: TakeSnapshotModalProps) {
  const [title, setTitle] = useState(defaultTitle());
  const [description, setDescription] = useState('');
  const [errors, setErrors] = useState<{ title?: string }>({});

  function defaultTitle() {
    const d = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${projectName ? `${projectName} — ` : ''}Snapshot ${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      setErrors({ title: 'Please enter a snapshot title' });
      return;
    }
    onSubmit({
      title: title.trim(),
      description: description.trim() || undefined,
    });
  };

  const handleClose = () => {
    if (!loading) {
      setTitle(defaultTitle());
      setDescription('');
      setErrors({});
      onClose();
    }
  };

  const total = currentTaskCount + currentRequirementCount + currentCaptureCount;

  return (
    <Modal
      open={open}
      onClose={handleClose}
      hideCloseButton
      size="md"
      renderBody={() => (
        <form onSubmit={handleSubmit} className="p-0">
          <div className="relative">
            <div className="absolute inset-x-0 top-0 h-28 bg-gradient-to-br from-accent-violet/20 via-accent-violet/10 to-transparent pointer-events-none rounded-t-2xl" />
            <div className="relative px-6 pt-6 pb-5 border-b border-white/10 flex items-start justify-between gap-4">
              <div className="flex items-start gap-3">
                <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-accent-violet to-accent-violet/70 text-ink-50 flex items-center justify-center shadow-pop">
                  <Camera className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-lg font-semibold text-ink-900 leading-tight">
                    Take Snapshot
                  </h2>
                  <p className="mt-0.5 text-sm text-ink-500">
                    Capture the current project context at this moment in time.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={handleClose}
                disabled={loading}
                className="w-9 h-9 rounded-xl flex items-center justify-center text-ink-600 hover:text-ink-700 hover:bg-night-900 transition-colors disabled:opacity-50"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>

          <div className="px-6 py-5 space-y-4.5">
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label
                  htmlFor="snap-title"
                  className="text-sm font-medium text-ink-800"
                >
                  Title
                </label>
                {errors.title && (
                  <span className="text-xs text-accent-rose">
                    {errors.title}
                  </span>
                )}
              </div>
              <Input
                id="snap-title"
                value={title}
                onChange={(e) => {
                  setTitle(e.target.value);
                  if (errors.title) setErrors({});
                }}
                placeholder="e.g. Sprint 12 planning — v2 design"
                className={cn(
                  errors.title &&
                    'border-accent-rose/40 focus:border-accent-rose focus:ring-accent-rose/20'
                )}
                disabled={loading}
                autoFocus
              />
            </div>

            <div>
              <label
                htmlFor="snap-desc"
                className="block text-sm font-medium text-ink-800 mb-1.5"
              >
                Description <span className="text-ink-600 font-normal">(optional)</span>
              </label>
              <textarea
                id="snap-desc"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                rows={3}
                placeholder="Notes on what this snapshot contains, why you saved it, related milestones..."
                disabled={loading}
                className={cn(
                  'w-full rounded-xl border border-white/10 bg-surface px-3.5 py-2.5 text-sm text-ink-900',
                  'placeholder:text-ink-600 resize-none transition-colors',
                  'focus:outline-none focus:ring-2 focus:ring-accent-violet/20 focus:border-accent-violet/50',
                  'disabled:opacity-60 disabled:cursor-not-allowed'
                )}
              />
            </div>

            <div className="rounded-2xl border border-white/10 bg-surface-soft p-4">
              <div className="flex items-center justify-between mb-3">
                <span className="text-sm font-medium text-ink-700 flex items-center gap-1.5">
                  <Sparkles className="w-4 h-4 text-accent-violet" />
                  Context to capture
                </span>
                <Badge variant="muted" size="sm">
                  {total} items
                </Badge>
              </div>
              <div className="grid grid-cols-3 gap-2 sm:gap-3">
                <CaptureItem
                  label="Tasks"
                  value={currentTaskCount}
                  tone="brand"
                />
                <CaptureItem
                  label="Reqs"
                  value={currentRequirementCount}
                  tone="mint"
                />
                <CaptureItem
                  label="Captures"
                  value={currentCaptureCount}
                  tone="amber"
                />
              </div>
            </div>
          </div>

          <div className="px-6 py-4 border-t border-white/10 flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
            <Button
              type="button"
              variant="ghost"
              onClick={handleClose}
              disabled={loading}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              variant="brand"
              disabled={loading}
              className="w-full sm:w-auto"
            >
              {loading ? (
                <>
                  <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                  Capturing snapshot...
                </>
              ) : (
                <>
                  <Camera className="w-4 h-4 mr-2" />
                  Take Snapshot
                </>
              )}
            </Button>
          </div>
        </form>
      )}
    />
  );
}

function CaptureItem({
  label,
  value,
  tone,
}: {
  label: string;
  value: number;
  tone: 'brand' | 'mint' | 'amber';
}) {
  const tones = {
    brand: 'bg-brand-50 text-brand-600 border-brand-100',
    mint: 'bg-accent-mint/10 text-accent-mint border-accent-mint/20',
    amber: 'bg-accent-amber/10 text-accent-amber border-accent-amber/20',
  };
  return (
    <div
      className={cn(
        'rounded-xl border px-2.5 sm:px-3 py-2 flex flex-col items-center justify-center text-center',
        tones[tone]
      )}
    >
      <span className="font-semibold text-lg leading-none">{value}</span>
      <span className="text-[10px] sm:text-xs mt-0.5 text-ink-500">{label}</span>
    </div>
  );
}
