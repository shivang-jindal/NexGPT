/**
 * Public surface of the NexGPT shared layer.
 *
 * Everything under `src/modules/**` should import from `@/shared` rather than
 * reaching into individual files, so the internal layout can keep evolving.
 */

/* types */
export * from './types';

/* utilities */
export { cn } from './utils/cn';
export { generateId, uid, nowIso } from './utils/id';
export * from './utils/date';
export * from './utils/badge';
export * from './utils/search';
export { normalizePhone, isValidE164, formatDisplay } from './utils/phone';
export { redactForAI } from './utils/redact';
export { toCsv, exportJson, buildStockExport, buildMessagesExport } from './utils/export';
export * from './constants';

/* search */
export type { SearchItem, SearchItemType } from './search';
export { filterItems, scoreMatch } from './search';

/* store */
export { useWorkOSStore, storeCreator } from './store/useWorkOSStore';
export type { WorkOSStore, WorkOSState, WorkOSActions, UIState } from './store/useWorkOSStore';
export {
  loadWorkOS,
  saveWorkOS,
  clearWorkOS,
  emptyPersistedState,
  hasPersistedState,
} from './store/persistence';
export { seedAll } from './data/demoProjects';

/* ai */
export { AIFacade, DemoAIProvider } from './ai/AIFacade';
export type { AIProvider, ExtractResult, AutopsyDelta } from './ai/AIFacade';

/* ui primitives */
export {
  Badge,
  criticalityVariant,
  SeverityBadge,
  PriorityBadge,
  StatusBadge,
  AIBadge,
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
  CardFooter,
  StatCard,
  Button,
  Skeleton,
  SkeletonCard,
  SkeletonStat,
  Progress,
  Input,
  Textarea,
  Select,
  EmptyState,
  Separator,
  Chip,
  Avatar,
  Modal,
  Drawer,
  ToastItem,
  ToastProvider,
  ToastViewport,
  CommandPalette,
  Overlays,
} from './components/ui';
export type {
  BadgeProps,
  BadgeVariant,
  ButtonProps,
  EmptyStateProps,
  InputProps,
  ModalProps,
  DrawerProps,
  ProgressProps,
  StatCardProps,
} from './components/ui';
export { ToastRegion } from './components/feedback/ToastRegion';

/* page chrome */
export { PageBody, PageHeader, Panel, Empty, Detail } from './components/layout/Page';
export type { PageHeaderProps } from './components/layout/Page';
