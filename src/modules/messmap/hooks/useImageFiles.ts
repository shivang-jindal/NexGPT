import { useCallback, useEffect, useState } from 'react';

export interface ImageFile {
  id: string;
  file: File;
  url: string;
  name: string;
  size: number;
}

const genId = () => Math.random().toString(36).slice(2, 10);

export function useImageFiles(initial?: File[]) {
  const [images, setImages] = useState<ImageFile[]>(() =>
    (initial ?? []).map((f) => ({
      id: genId(),
      file: f,
      url: URL.createObjectURL(f),
      name: f.name,
      size: f.size,
    })),
  );

  useEffect(() => {
    return () => {
      images.forEach((img) => URL.revokeObjectURL(img.url));
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const addFiles = useCallback((files: FileList | File[]) => {
    const arr = Array.from(files).filter((f) => f.type.startsWith('image/'));
    const mapped: ImageFile[] = arr.map((f) => ({
      id: genId(),
      file: f,
      url: URL.createObjectURL(f),
      name: f.name,
      size: f.size,
    }));
    setImages((prev) => [...prev, ...mapped]);
  }, []);

  const removeImage = useCallback((id: string) => {
    setImages((prev) => {
      const target = prev.find((p) => p.id === id);
      if (target) URL.revokeObjectURL(target.url);
      return prev.filter((p) => p.id !== id);
    });
  }, []);

  const clearAll = useCallback(() => {
    setImages((prev) => {
      prev.forEach((p) => URL.revokeObjectURL(p.url));
      return [];
    });
  }, []);

  return {
    images,
    addFiles,
    removeImage,
    clearAll,
    isEmpty: images.length === 0,
    count: images.length,
  };
}
