/**
 * Legacy path kept so existing `@/lib/utils` imports keep resolving.
 *
 * `cn` now has a single implementation in `@/shared/utils/cn`; this module
 * only re-exports it plus two display helpers. Prefer importing from
 * `@/shared` in new code.
 */
export { cn } from '@/shared/utils/cn';

export function getTimeOfDay(): 'morning' | 'afternoon' | 'evening' {
  const h = new Date().getHours();
  if (h < 12) return 'morning';
  if (h < 18) return 'afternoon';
  return 'evening';
}

export function formatDate(date: Date | string): string {
  const d = typeof date === 'string' ? new Date(date) : date;
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}
