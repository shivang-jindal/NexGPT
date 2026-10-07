import { useState, useRef, useCallback, useEffect } from 'react';
import {
  Upload,
  X,
  Image as ImageIcon,
  Sparkles,
  Loader2,
  FolderOpen,
} from 'lucide-react';
import { Button } from '@/shared/components/Button';
import { cn } from '@/shared/utils/cn';
import type { ScreenshotCard } from '@/shared/types';
import { AIFacade } from '@/shared/ai/AIFacade';
import { Toast } from '@/shared/components/Toast';
import { uploadScreenshot } from '@/shared/services/uploads';
import { useWorkOSWholesalerStore } from '@/store/workosStore';
import type { UploadedImage } from './types';

interface UploaderProps {
  onAnalyzeComplete?: (cards: ScreenshotCard[]) => void;
  /** Project the parsed cards are filed under. */
  projectId?: string;
  className?: string;
}

export default function Uploader({
  onAnalyzeComplete,
  projectId,
  className,
}: UploaderProps) {
  const [isDragging, setIsDragging] = useState(false);
  const [images, setImages] = useState<UploadedImage[]>([]);
  const [analyzing, setAnalyzing] = useState(false);
  const [analyzeProgress, setAnalyzeProgress] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const dragCounter = useRef(0);

  // The operator's display name goes into the stored filename, so it is read at
  // upload time rather than baked in at module load. It lives on the wholesaler
  // store; the other store has no identity fields at all.
  const operatorName = useWorkOSWholesalerStore((s) => s.appSettings.operatorName);

  /** Persist one image, recording whichever outcome actually happened. */
  const storeOne = useCallback(
    async (entry: UploadedImage) => {
      try {
        const stored = await uploadScreenshot(entry.file, operatorName);
        setImages((prev) =>
          prev.map((i) =>
            i.id === entry.id
              ? { ...i, uploadState: 'stored', storedName: stored.name, uploadError: null }
              : i,
          ),
        );
      } catch (err) {
        // Kept in the list rather than silently dropped. The operator can still
        // analyze it, and can retry, which is better than a screenshot vanishing
        // because the disk service was briefly down.
        const message = err instanceof Error ? err.message : 'Unknown error';
        setImages((prev) =>
          prev.map((i) =>
            i.id === entry.id ? { ...i, uploadState: 'failed', uploadError: message } : i,
          ),
        );
      }
    },
    [operatorName],
  );

  const retryUpload = useCallback(
    (id: string) => {
      setImages((prev) =>
        prev.map((i) => (i.id === id ? { ...i, uploadState: 'uploading', uploadError: null } : i)),
      );
      const target = images.find((i) => i.id === id);
      if (target) void storeOne({ ...target, uploadState: 'uploading', uploadError: null });
    },
    [images, storeOne],
  );

  useEffect(() => {
    return () => {
      images.forEach((img) => URL.revokeObjectURL(img.preview));
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const processFiles = useCallback(
    (files: FileList | File[]) => {
      // Mirrors the sidecar's magic-byte allow-list. Kept in sync deliberately:
      // the client check is for a fast, clear message, and the server check is
      // the one that actually decides.
      const validTypes = ['image/png', 'image/jpeg', 'image/jpg', 'image/webp', 'image/gif'];
      const fileArray = Array.from(files).filter((f) => validTypes.includes(f.type));

      if (fileArray.length === 0 && files.length > 0) {
        Toast.show({
          title: 'Invalid file type',
          description: 'Please upload PNG, JPG, WebP, or GIF images.',
          variant: 'error',
        });
        return;
      }

      const newImages: UploadedImage[] = fileArray.map((file) => ({
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
        file,
        preview: URL.createObjectURL(file),
        name: file.name,
        size: file.size,
        uploadState: 'uploading',
        storedName: null,
        uploadError: null,
      }));

      setImages((prev) => [...prev, ...newImages]);

      // Start the writes without awaiting, so a folder of 20 screenshots does
      // not block the UI on the slowest one before any of them appear.
      newImages.forEach((entry) => void storeOne(entry));
    },
    [storeOne],
  );

  const handleDragEnter = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    dragCounter.current += 1;
    if (e.dataTransfer.items && e.dataTransfer.items.length > 0) {
      setIsDragging(true);
    }
  }, []);

  const handleDragLeave = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    dragCounter.current -= 1;
    if (dragCounter.current <= 0) {
      setIsDragging(false);
      dragCounter.current = 0;
    }
  }, []);

  const handleDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
  }, []);

  const handleDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      e.stopPropagation();
      setIsDragging(false);
      dragCounter.current = 0;
      if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
        processFiles(e.dataTransfer.files);
      }
    },
    [processFiles]
  );

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files?.length) {
      processFiles(e.target.files);
      e.target.value = '';
    }
  };

  const handleRemoveImage = (id: string) => {
    setImages((prev) => {
      const target = prev.find((i) => i.id === id);
      if (target) URL.revokeObjectURL(target.preview);
      return prev.filter((i) => i.id !== id);
    });
  };

  const handleClearAll = () => {
    images.forEach((img) => URL.revokeObjectURL(img.preview));
    setImages([]);
  };

  const handleAnalyze = async () => {
    if (images.length === 0) return;
    // Belt and braces: the button is disabled while saving, but a keyboard
    // activation or a stale click could still land here.
    if (images.some((i) => i.uploadState === 'uploading')) return;
    setAnalyzing(true);
    setAnalyzeProgress(0);

    const results: ScreenshotCard[] = [];

    try {
      for (let i = 0; i < images.length; i++) {
        const img = images[i];
        try {
          // The parser returns several cards per image (regions of interest).
          const cards = await AIFacade.parseScreenshot(
            img.file,
            projectId || 'snapflow',
            undefined,
          );
          results.push(...cards);
        } catch (err) {
          Toast.show({
            title: `Failed to analyze ${img.name}`,
            description: err instanceof Error ? err.message : 'Unknown error',
            variant: 'error',
          });
        }
        setAnalyzeProgress(Math.round(((i + 1) / images.length) * 100));
      }

      if (results.length > 0) {
        onAnalyzeComplete?.(results);
        // Never claim everything is saved when some writes failed. The operator
        // is about to lose the in-app reference to these files.
        const unsaved = images.filter((i) => i.uploadState === 'failed').length;
        Toast.show({
          title: 'Analysis complete',
          description:
            unsaved > 0
              ? `Extracted data from ${results.length} screenshot${results.length > 1 ? 's' : ''}. ${unsaved} image${unsaved > 1 ? 's' : ''} could not be saved to disk.`
              : `Extracted data from ${results.length} screenshot${results.length > 1 ? 's' : ''}.`,
          variant: unsaved > 0 ? 'error' : 'success',
        });
        handleClearAll();
      }
    } finally {
      setAnalyzing(false);
      setAnalyzeProgress(0);
    }
  };

  const formatSize = (bytes: number) => {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  };

  // Storage progress is shown honestly: "saved" means the sidecar confirmed a
  // filename, not merely that a thumbnail rendered.
  const storedCount = images.filter((i) => i.uploadState === 'stored').length;
  const pendingCount = images.filter((i) => i.uploadState === 'uploading').length;
  const failedCount = images.filter((i) => i.uploadState === 'failed').length;
  const saving = pendingCount > 0;

  return (
    <div className={cn('space-y-4', className)}>
      <div
        onDragEnter={handleDragEnter}
        onDragLeave={handleDragLeave}
        onDragOver={handleDragOver}
        onDrop={handleDrop}
        onClick={() => !analyzing && inputRef.current?.click()}
        className={cn(
          'relative rounded-2xl border-2 border-dashed transition-all duration-200 cursor-pointer overflow-hidden',
          'bg-grid-soft bg-[size:22px_22px]',
          isDragging
            ? 'border-brand-400 bg-brand-50/40 scale-[1.01] shadow-lift'
            : 'border-white/10 hover:border-white/[0.14] hover:bg-surface-soft',
          analyzing && 'cursor-not-allowed opacity-70'
        )}
      >
        <div className="flex flex-col items-center justify-center px-6 py-12 sm:py-16">
          <div
            className={cn(
              'w-16 h-16 rounded-2xl flex items-center justify-center mb-4 transition-colors',
              isDragging ? 'bg-brand-500 text-ink-50' : 'bg-brand-50 text-brand-500'
            )}
          >
            {analyzing ? (
              <Loader2 className="w-8 h-8 animate-spin" />
            ) : (
              <Upload className="w-8 h-8" />
            )}
          </div>
          <h3 className="text-lg font-semibold text-ink-900 text-center">
            {isDragging ? 'Drop images here' : 'Drop screenshots here'}
          </h3>
          <p className="mt-1 text-sm text-ink-500 text-center max-w-md">
            {analyzing
              ? `Analyzing... ${analyzeProgress}%`
              : 'or click to browse — PNG, JPG, WebP up to 10MB each'}
          </p>
          {!analyzing && (
            <div className="mt-5 flex items-center gap-3">
              <Button
                size="sm"
                variant="brand"
                onClick={(e) => {
                  e.stopPropagation();
                  inputRef.current?.click();
                }}
              >
                <FolderOpen className="w-4 h-4 mr-2" />
                Choose files
              </Button>
              <span className="text-xs text-ink-600">or drag & drop</span>
            </div>
          )}
        </div>

        {analyzing && analyzeProgress > 0 && (
          <div className="absolute bottom-0 left-0 right-0 h-1.5 bg-night-800">
            <div
              className="h-full bg-brand-500 transition-all duration-300 ease-out"
              style={{ width: `${analyzeProgress}%` }}
            />
          </div>
        )}

        <input
          ref={inputRef}
          type="file"
          accept="image/png,image/jpeg,image/jpg,image/webp,image/gif"
          multiple
          onChange={handleFileSelect}
          className="hidden"
          disabled={analyzing}
        />
      </div>

      {images.length > 0 && (
        <div className="space-y-4 animate-slide-up">
          <div className="flex items-center justify-between">
            <div className="text-sm font-medium text-ink-700">
              {images.length} image{images.length > 1 ? 's' : ''}
              {storedCount > 0 && (
                <span className="text-ink-500">
                  {' · '}
                  {storedCount} saved
                </span>
              )}
              {pendingCount > 0 && (
                <span className="text-ink-500">
                  {' · '}
                  {pendingCount} saving
                </span>
              )}
              {failedCount > 0 && (
                <span className="text-accent-rose">
                  {' · '}
                  {failedCount} not saved
                </span>
              )}
            </div>
            <Button
              size="sm"
              variant="ghost"
              onClick={handleClearAll}
              disabled={analyzing}
            >
              <X className="w-4 h-4 mr-1" />
              Clear all
            </Button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3">
            {images.map((img) => (
              <div
                key={img.id}
                className="relative group rounded-xl overflow-hidden bg-surface-muted border border-white/10 aspect-square shadow-soft animate-fade-in"
              >
                <img
                  src={img.preview}
                  alt={img.name}
                  className="w-full h-full object-cover"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-ink-950/60 via-transparent to-transparent opacity-0 group-hover:opacity-100 transition-opacity">
                  <button
                    type="button"
                    onClick={() => handleRemoveImage(img.id)}
                    disabled={analyzing}
                    aria-label={`Remove ${img.name}`}
                    className="absolute top-2 right-2 w-7 h-7 rounded-full bg-black/80 text-white flex items-center justify-center hover:bg-accent-rose transition-colors disabled:opacity-50"
                  >
                    <X className="w-4 h-4" />
                  </button>
                  <div className="absolute bottom-0 left-0 right-0 p-2.5">
                    <p className="text-xs text-white font-medium truncate">
                      {/* The server-assigned name once it exists; the picked
                          filename until then, since that is what the operator
                          recognises. */}
                      {img.storedName || img.name}
                    </p>
                    <p className="text-[11px] text-white/70 mt-0.5">
                      {formatSize(img.size)}
                    </p>
                  </div>
                </div>

                {/* Storage state. Present without hover, because whether a
                    screenshot actually reached disk is not something to hide
                    behind a hover. */}
                {img.uploadState === 'uploading' && (
                  <div className="absolute top-2 left-2 flex items-center gap-1 bg-black/80 text-white px-1.5 py-0.5 text-[10px] font-medium">
                    <Loader2 className="w-3 h-3 animate-spin" />
                    Saving
                  </div>
                )}

                {img.uploadState === 'failed' && (
                  <div className="absolute inset-x-0 bottom-0 bg-accent-rose/90 text-white p-2">
                    <p className="text-[10px] font-medium truncate">
                      {img.uploadError || 'Could not save to disk'}
                    </p>
                    <button
                      type="button"
                      onClick={() => retryUpload(img.id)}
                      disabled={analyzing}
                      className="mt-1 text-[10px] font-medium underline hover:no-underline disabled:opacity-50"
                    >
                      Retry
                    </button>
                  </div>
                )}

                <div className="absolute bottom-2 left-2 right-2 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity">
                  <div className="flex justify-between items-end">
                    <div>
                      <p className="text-[11px] font-medium text-white truncate drop-shadow-sm">
                        {img.storedName || img.name}
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-end gap-3 pt-2">
            <Button
              variant="brand"
              onClick={handleAnalyze}
              // Blocked while writes are in flight. A successful analysis clears
              // the list, which would drop the operator's reference to a file
              // that is still being written - it would land on disk with nothing
              // pointing at it.
              disabled={analyzing || images.length === 0 || saving}
              className="w-full sm:w-auto"
            >
              {analyzing ? (
                <>
                  <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                  Analyzing {images.length} image{images.length > 1 ? 's' : ''}...
                </>
              ) : saving ? (
                <>
                  <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                  Saving to disk...
                </>
              ) : (
                <>
                  <Sparkles className="w-4 h-4 mr-2" />
                  Analyze {images.length > 1 ? `All ${images.length}` : ''} with AI
                </>
              )}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
