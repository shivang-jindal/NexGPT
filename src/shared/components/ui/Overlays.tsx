import React from 'react';
import { ToastViewport } from './Toast';
import { GlobalSearch } from '@/layouts/components/GlobalSearch';
import { CaptureModal } from '@/layouts/components/CaptureModal';

/**
 * Single mount point for every app-wide overlay. Rendered once by `App`.
 */
export const Overlays: React.FC = () => (
  <>
    <GlobalSearch />
    <CaptureModal />
    <ToastViewport />
  </>
);
