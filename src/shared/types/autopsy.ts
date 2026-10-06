import type { Blocker, Insight, Lesson, TimelineEvent } from './domain';

export interface AutopsyBlockerStats {
  total: number;
  resolved: number;
  patterns: Array<{ label: string; count: number }>;
}

export interface AutopsySummary {
  totalDays: number;
  taskDoneRate: number;
  avgBlockerResolveHours: number;
}

/** Full result of a project post-mortem. */
export interface AutopsyResult {
  projectId: string;
  summary: AutopsySummary;
  timeline: TimelineEvent[];
  blockers: AutopsyBlockerStats;
  lessons: Lesson[];
  insights: Insight[];
  ranAt: string;
}

/** Persisted record of one autopsy run. */
export interface AutopsyRecord extends AutopsyResult {
  id: string;
}

/** Compact statistics returned by {@link DemoAIProvider.autopsyProject}. */
export interface AutopsyDelta {
  timeline: TimelineEvent[];
  lessons: Lesson[];
  insights: Insight[];
}

export type { Blocker, Insight, Lesson, TimelineEvent };
