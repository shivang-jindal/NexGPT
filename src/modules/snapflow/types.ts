import type { ScreenshotCard } from '@/shared/types';

export type GalleryView = 'grid' | 'list';

export interface UploadedImage {
  id: string;
  file: File;
  preview: string;
  name: string;
  size: number;
}

export interface ExportOptions {
  format: 'csv' | 'json';
  includeImageData?: boolean;
}

export type ScreenshotCardWithMeta = ScreenshotCard & {
  order?: number;
};
