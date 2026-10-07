import type { ScreenshotCard } from '@/shared/types';

export type GalleryView = 'grid' | 'list';

/**
 * Where a screenshot is in its trip to local disk.
 *
 * `preview` is an object URL and exists the instant the file is picked, so the
 * operator sees a thumbnail before the write finishes. It is not evidence of
 * persistence — only `stored` is.
 */
export type UploadState = 'uploading' | 'stored' | 'failed';

export interface UploadedImage {
  id: string;
  file: File;
  /** Object URL. Revoked on removal and on unmount. */
  preview: string;
  /** The operator's original filename. Shown while uploading, since it is what they recognise. */
  name: string;
  size: number;
  uploadState: UploadState;
  /**
   * The filename the sidecar assigned. Null until stored, and thereafter the
   * only name that exists on disk — `name` is just what the picker gave us.
   */
  storedName: string | null;
  /** Populated when `uploadState` is `failed`. */
  uploadError: string | null;
}

export interface ExportOptions {
  format: 'csv' | 'json';
  includeImageData?: boolean;
}

export type ScreenshotCardWithMeta = ScreenshotCard & {
  order?: number;
};
