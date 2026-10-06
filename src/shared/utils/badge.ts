import type {
  AIStatus,
  FindingSeverity,
  TaskStatus,
  TaskPriority,
  ProjectStatus,
  DeadlineStatus,
} from '../types';

export interface BadgeResult {
  label: string;
  className: string;
}

const BASE =
  'inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset';

const AI_STATUS_MAP: Record<AIStatus, BadgeResult> = {
  CONFIRMED: {
    label: 'Confirmed',
    className: `${BASE} bg-white/[0.10] text-ink-500 ring-white/[0.12]`,
  },
  INFERRED: {
    label: 'Inferred',
    className: `${BASE} bg-white/[0.08] text-ink-700 ring-white/[0.12]`,
  },
  UNCERTAIN: {
    label: 'Uncertain',
    className: `${BASE} bg-rose-500/[0.12] text-rose-300 ring-rose-600/20`,
  },
  REJECTED: {
    label: 'Rejected',
    className: `${BASE} bg-rose-500/[0.12] text-rose-300 ring-rose-600/20`,
  },
  NEEDS_REVIEW: {
    label: 'Needs review',
    className: `${BASE} bg-white/[0.08] text-ink-700 ring-white/[0.12]`,
  },
  ERROR: {
    label: 'Error',
    className: `${BASE} bg-rose-500/[0.12] text-rose-300 ring-rose-600/20`,
  },
};

export function aiStatusBadge(status: AIStatus): BadgeResult {
  return AI_STATUS_MAP[status];
}

const FINDING_SEVERITY_MAP: Record<any, BadgeResult> = {
  low: {
    label: 'Low',
    className: `${BASE} bg-slate-500/[0.12] text-slate-400 ring-slate-600/20`,
  },
  LOW: {
    label: 'Low',
    className: `${BASE} bg-slate-500/[0.12] text-slate-400 ring-slate-600/20`,
  },
  medium: {
    label: 'Medium',
    className: `${BASE} bg-white/[0.10] text-ink-500 ring-white/[0.12]`,
  },
  MEDIUM: {
    label: 'Medium',
    className: `${BASE} bg-white/[0.10] text-ink-500 ring-white/[0.12]`,
  },
  high: {
    label: 'High',
    className: `${BASE} bg-white/[0.08] text-ink-700 ring-white/[0.12]`,
  },
  HIGH: {
    label: 'High',
    className: `${BASE} bg-white/[0.08] text-ink-700 ring-white/[0.12]`,
  },
  critical: {
    label: 'Critical',
    className: `${BASE} bg-rose-500/[0.12] text-rose-300 ring-rose-600/20`,
  },
  CRITICAL: {
    label: 'Critical',
    className: `${BASE} bg-rose-500/[0.12] text-rose-300 ring-rose-600/20`,
  },
};

export function findingSeverityBadge(severity: FindingSeverity): BadgeResult {
  return FINDING_SEVERITY_MAP[severity];
}

const TASK_STATUS_MAP: Record<TaskStatus, BadgeResult> = {
  todo: {
    label: 'To do',
    className: `${BASE} bg-slate-500/[0.12] text-slate-400 ring-slate-600/20`,
  },
  in_progress: {
    label: 'In progress',
    className: `${BASE} bg-white/[0.10] text-ink-500 ring-white/[0.12]`,
  },
  done: {
    label: 'Done',
    className: `${BASE} bg-white/[0.10] text-ink-500 ring-white/[0.12]`,
  },
  blocked: {
    label: 'Blocked',
    className: `${BASE} bg-rose-500/[0.12] text-rose-300 ring-rose-600/20`,
  },
  review: {
    label: 'Review',
    className: `${BASE} bg-white/[0.08] text-ink-700 ring-white/[0.12]`,
  },
  cancelled: {
    label: 'Cancelled',
    className: `${BASE} bg-slate-500/[0.12] text-slate-600 ring-slate-500/20`,
  },
};

export function taskStatusBadge(status: TaskStatus): BadgeResult {
  return TASK_STATUS_MAP[status];
}

const TASK_PRIORITY_MAP: Record<TaskPriority, BadgeResult> = {
  low: {
    label: 'Low',
    className: `${BASE} bg-slate-500/[0.12] text-slate-600 ring-slate-500/20`,
  },
  medium: {
    label: 'Medium',
    className: `${BASE} bg-white/[0.08] text-ink-700 ring-white/[0.12]`,
  },
  high: {
    label: 'High',
    className: `${BASE} bg-rose-500/[0.12] text-rose-300 ring-rose-600/20`,
  },
  urgent: {
    label: 'Urgent',
    className: `${BASE} bg-rose-500/[0.12] text-rose-300 ring-rose-600/20`,
  },
  critical: {
    label: 'Critical',
    className: `${BASE} bg-rose-500/[0.18] text-rose-300 ring-rose-700/25`,
  },
};

export function taskPriorityBadge(priority: TaskPriority): BadgeResult {
  return TASK_PRIORITY_MAP[priority];
}

const PROJECT_STATUS_MAP: Record<ProjectStatus, BadgeResult> = {
  planning: {
    label: 'Planning',
    className: `${BASE} bg-white/[0.10] text-ink-500 ring-white/[0.12]`,
  },
  active: {
    label: 'Active',
    className: `${BASE} bg-white/[0.10] text-ink-500 ring-white/[0.12]`,
  },
  paused: {
    label: 'Paused',
    className: `${BASE} bg-white/[0.08] text-ink-700 ring-white/[0.12]`,
  },
  'on-hold': {
    label: 'On hold',
    className: `${BASE} bg-white/[0.08] text-ink-700 ring-white/[0.12]`,
  },
  completed: {
    label: 'Completed',
    className: `${BASE} bg-white/[0.10] text-ink-500 ring-white/[0.12]`,
  },
  done: {
    label: 'Done',
    className: `${BASE} bg-white/[0.10] text-ink-500 ring-white/[0.12]`,
  },
  archived: {
    label: 'Archived',
    className: `${BASE} bg-slate-500/[0.12] text-slate-600 ring-slate-500/20`,
  },
};

export function projectStatusBadge(status: ProjectStatus): BadgeResult {
  return PROJECT_STATUS_MAP[status];
}

const DEADLINE_STATUS_MAP: Record<DeadlineStatus, BadgeResult> = {
  upcoming: {
    label: 'Upcoming',
    className: `${BASE} bg-white/[0.10] text-ink-500 ring-white/[0.12]`,
  },
  'due-soon': {
    label: 'Due soon',
    className: `${BASE} bg-white/[0.08] text-ink-700 ring-white/[0.12]`,
  },
  overdue: {
    label: 'Overdue',
    className: `${BASE} bg-rose-500/[0.12] text-rose-300 ring-rose-600/20`,
  },
  done: {
    label: 'Done',
    className: `${BASE} bg-white/[0.10] text-ink-500 ring-white/[0.12]`,
  },
  on_track: {
    label: 'On track',
    className: `${BASE} bg-white/[0.10] text-ink-500 ring-white/[0.12]`,
  },
  at_risk: {
    label: 'At risk',
    className: `${BASE} bg-white/[0.08] text-ink-700 ring-white/[0.12]`,
  },
  missed: {
    label: 'Missed',
    className: `${BASE} bg-rose-500/[0.12] text-rose-300 ring-rose-600/20`,
  },
  met: {
    label: 'Met',
    className: `${BASE} bg-white/[0.10] text-ink-500 ring-white/[0.12]`,
  },
};

export function deadlineStatusBadge(status: DeadlineStatus): BadgeResult {
  return DEADLINE_STATUS_MAP[status];
}
