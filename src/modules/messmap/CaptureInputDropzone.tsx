import * as React from 'react';
import { UploadCloud, X, Image as ImageIcon } from 'lucide-react';
import { cn } from '../../shared/utils/cn';
import { Button } from '../../shared/components/ui/Button';
import type { ImageFile } from './hooks/useImageFiles';
import { useImageFiles } from './hooks/useImageFiles';

interface CaptureInputDropzoneProps {
  value: ReturnType<typeof useImageFiles>;
  className?: string;
}

export const CaptureInputDropzone: React.FC<CaptureInputDropzoneProps> = ({
  value,
  className,
}) => {
  const { images, addFiles, removeImage, clearAll, isEmpty, count } = value;
  const [isDrag, setIsDrag] = React.useState(false);
  const inputRef = React.useRef<HTMLInputElement>(null);

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDrag(false);
    if (e.dataTransfer.files.length) addFiles(e.dataTransfer.files);
  };

  return (
    <div className={cn('flex flex-col gap-3', className)}>
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setIsDrag(true);
        }}
        onDragLeave={() => setIsDrag(false)}
        onDrop={onDrop}
        onClick={() => inputRef.current?.click()}
        className={cn(
          'group relative flex cursor-pointer flex-col items-center justify-center gap-3 rounded-2xl border-2 border-dashed px-6 py-10 text-center transition-all',
          isDrag
            ? 'border-brand-500 bg-brand-50/70 scale-[1.01]'
            : 'border-white/[0.14]/70 bg-surface-soft hover:border-brand-400 hover:bg-brand-50/40',
        )}
      >
        <div
          className={cn(
            'flex h-14 w-14 items-center justify-center rounded-2xl transition',
            isDrag ? 'bg-brand-600 text-ink-50' : 'bg-surface text-brand-600 shadow-soft border border-white/10',
          )}
        >
          <UploadCloud className="h-7 w-7" />
        </div>
        <div>
          <p className="text-sm font-semibold text-ink-800">
            Drop screenshots or click to upload
          </p>
          <p className="mt-1 text-xs text-ink-500">
            PNG, JPG, up to 10 MB each · {count ? count + ' uploaded' : 'drag anywhere here'}
          </p>
        </div>
        <input
          ref={inputRef}
          type="file"
          accept="image/*"
          multiple
          className="hidden"
          onChange={(e) => e.target.files && addFiles(e.target.files)}
        />
      </div>

      {!isEmpty && (
        <>
          <div className="flex items-center justify-between px-1">
            <div className="text-xs font-medium text-ink-600 flex items-center gap-1.5">
              <ImageIcon className="h-3.5 w-3.5" />
              Uploaded ({count})
            </div>
            <Button variant="ghost" size="sm" onClick={clearAll}>
              Clear all
            </Button>
          </div>
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 md:grid-cols-3">
            {images.map((img) => (
              <Thumbnail key={img.id} image={img} onRemove={() => removeImage(img.id)} />
            ))}
          </div>
        </>
      )}
    </div>
  );
};

const Thumbnail: React.FC<{ image: ImageFile; onRemove: () => void }> = ({
  image,
  onRemove,
}) => {
  return (
    <div className="group relative aspect-square overflow-hidden rounded-xl border border-white/10 bg-night-900">
      <img
        src={image.url}
        alt={image.name}
        className="h-full w-full object-cover"
      />
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onRemove();
        }}
        className="absolute right-1.5 top-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-black/[0.55] text-white opacity-0 transition group-hover:opacity-100 hover:bg-black/75"
        aria-label="Remove image"
      >
        <X className="h-3.5 w-3.5" />
      </button>
      <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/60 to-transparent px-2 py-1.5">
        <p className="truncate text-[10px] font-medium text-white">{image.name}</p>
      </div>
    </div>
  );
};
