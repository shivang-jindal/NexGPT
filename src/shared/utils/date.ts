import {
  formatRelative as dfFormatRelative,
  formatDistanceToNow,
  isAfter,
  differenceInDays,
  parseISO,
  isToday,
  isTomorrow,
  format,
} from 'date-fns';

function toDate(input: Date | string | number): Date {
  if (input instanceof Date) return input;
  if (typeof input === 'number') return new Date(input);
  return parseISO(input);
}

export function formatRelative(date: Date | string | number): string {
  const d = toDate(date);
  if (Number.isNaN(d.getTime())) return 'Invalid date';
  return dfFormatRelative(d, new Date());
}

export function formatDue(date: Date | string | number): string {
  const d = toDate(date);
  if (Number.isNaN(d.getTime())) return 'No due date';
  if (isToday(d)) return 'Today';
  if (isTomorrow(d)) return 'Tomorrow';
  const diff = differenceInDays(d, new Date());
  if (diff > 0 && diff < 7) {
    return format(d, 'EEEE, MMM d');
  }
  return format(d, 'MMM d, yyyy');
}

/**
 * Compact due-date label for inline badges: `Today`, `Tomorrow`, `in 4d`,
 * `3d late`, or an absolute date beyond a week.
 */
export function formatDueDate(date: Date | string | number | undefined | null): string {
  if (date == null || date === '') return 'No date';
  const d = toDate(date);
  if (Number.isNaN(d.getTime())) return 'Invalid date';
  if (isToday(d)) return 'Today';
  if (isTomorrow(d)) return 'Tomorrow';

  const diff = differenceInDays(d, new Date());
  if (diff < 0) return `${Math.abs(diff)}d late`;
  if (diff <= 7) return `in ${diff}d`;
  return format(d, 'MMM d');
}

export function isOverdue(date: Date | string | number): boolean {
  const d = toDate(date);
  if (Number.isNaN(d.getTime())) return false;
  return isAfter(new Date(), d);
}

export function daysBetween(a: Date | string | number, b: Date | string | number): number {
  const da = toDate(a);
  const db = toDate(b);
  return Math.abs(differenceInDays(da, db));
}

export { formatDistanceToNow };
