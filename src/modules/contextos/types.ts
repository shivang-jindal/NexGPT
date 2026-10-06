import type { ContextSnapshot } from '@/shared/types';

export interface CreateSnapshotInput {
  title: string;
  description?: string;
}

export interface CloneProjectInput {
  sourceSnapshotId: string;
  projectName: string;
}

export type SnapshotAction =
  | 'restore'
  | 'clone'
  | 'rename'
  | 'delete';

export type SnapshotCardSize = 'sm' | 'md' | 'lg';
