/**
 * Canonical domain model for NexGPT.
 *
 * This module is the single source of truth for the project-management /
 * AI-capture domain (MessMap, Radar, SnapFlow, Contextos, Autopsy).
 *
 * NOTE ON WIDE UNIONS
 * -------------------
 * Several unions below are intentionally permissive supersets. The UI modules
 * were written against two earlier revisions of this schema and still label
 * statuses with the older vocabulary (e.g. requirement `draft`/`approved`
 * alongside `new`/`accepted`). Widening the union keeps every call site honest
 * without scattering casts, and the badge helpers in `shared/utils/badge.ts`
 * degrade gracefully for unknown values.
 */

/* ------------------------------------------------------------------ */
/* AI provenance                                                       */
/* ------------------------------------------------------------------ */

export type AIStatus =
  | 'INFERRED'
  | 'CONFIRMED'
  | 'REJECTED'
  | 'NEEDS_REVIEW'
  | 'ERROR'
  | 'UNCERTAIN';

export type EntityKind =
  | 'task'
  | 'requirement'
  | 'finding'
  | 'capture'
  | 'screenshot'
  | 'blocker'
  | 'decision'
  | 'snapshot'
  | 'lesson'
  | 'insight';

/** PascalCase entity labels used by the AI-meta drawer / tooltips. */
export type EntityType =
  | 'Project'
  | 'Capture'
  | 'Task'
  | 'Requirement'
  | 'Deadline'
  | 'Blocker'
  | 'Finding'
  | 'Decision'
  | 'Screenshot'
  | 'Snapshot'
  | 'Lesson'
  | 'Insight'
  | 'Note';

/* ------------------------------------------------------------------ */
/* Scalar unions                                                       */
/* ------------------------------------------------------------------ */

export type TaskStatus =
  | 'todo'
  | 'in_progress'
  | 'review'
  | 'blocked'
  | 'done'
  | 'cancelled';

export type TaskPriority = 'low' | 'medium' | 'high' | 'urgent' | 'critical';

export type RequirementStatus =
  // canonical
  | 'new'
  | 'investigating'
  | 'accepted'
  | 'rejected'
  | 'done'
  // legacy labels still rendered by the Projects + Requirements modules
  | 'open'
  | 'ambiguous'
  | 'draft'
  | 'approved'
  | 'validated'
  | 'in_progress';

export type RequirementType =
  | 'functional'
  | 'non-functional'
  | 'nonfunctional'
  | 'business'
  | 'technical'
  | 'security'
  | 'compliance'
  | 'performance'
  | 'usability'
  | 'other';

/** Free-form category chip rendered on requirement cards. */
export type RequirementCategory = string;

/** MoSCoW-style criticality inferred by the demo AI provider. */
export type RequirementCriticality = 'must' | 'should' | 'could' | 'wont';

export type Severity = 'low' | 'medium' | 'high' | 'critical';

export type BlockerSeverity = 'low' | 'medium' | 'high' | 'critical';

export type BlockerStatus = 'open' | 'resolved' | 'dismissed';

export type ProjectStatus =
  | 'planning'
  | 'active'
  | 'on-hold'
  | 'paused'
  | 'completed'
  | 'done'
  | 'archived';

export type DeadlineStatus =
  | 'upcoming'
  | 'due-soon'
  | 'overdue'
  | 'done'
  | 'on_track'
  | 'at_risk'
  | 'missed'
  | 'met';

export type DependencyType = 'blocks' | 'depends-on' | 'related';

/**
 * Legacy dependency discriminator (`kind`). Kept optional; `type` is the
 * canonical field written by the AI provider and the store.
 */
export type DependencyKind = 'blocks' | 'depends-on' | 'related';

/**
 * Canonical, lowercase, single-case.
 *
 * This was previously `| 'low' | ... | 'LOW' | 'CRITICAL'` — both cases of every
 * value, for one field. Nothing in the codebase ever produced an uppercase value
 * (`demoProjects.ts` is uniformly lowercase), so the uppercase members bought nothing
 * and cost a great deal:
 *
 * - every comparison against a lowercase literal became unsound. `RadarFindingsList`
 *   filters with `f.severity !== filterSeverity` and groups with `=== sev`, so an
 *   uppercase record matched no filter and fell out of every group.
 * - `Badge`'s `severity` lookup missed, because `severityTone['HIGH']` is `undefined`,
 *   and the badge silently rendered in the default tone instead of its severity.
 * - `FindingSeverityCounters` needed a `String(severity).toLowerCase()` shim purely to
 *   survive a type it should never have been handed.
 *
 * One spelling, one meaning. Records already in Firestore or localStorage are
 * normalised on ingest by `normaliseFinding`, so this is not a breaking data change.
 */
export type FindingSeverity = 'low' | 'medium' | 'high' | 'critical' | 'info' | 'warning';

export type FindingCategory =
  | 'scope-gap'
  | 'risk'
  | 'tech-debt'
  | 'missing-test'
  | 'ux'
  | 'security'
  | 'performance'
  | 'other';

/** Radar taxonomy shown as the "Finding type" filter. */
export type FindingType = 'gap' | 'conflict' | 'ambiguity' | 'risk' | 'missing';

/** Legacy Radar taxonomy emitted by the demo provider. */
export type LegacyFindingType =
  | 'MISSING'
  | 'AMBIGUOUS'
  | 'CONFLICTING'
  | 'ASSUMPTION'
  | 'IMPLICIT_DEP';

export type LessonImpact = 'low' | 'medium' | 'high';

export type LessonCategory =
  | 'planning'
  | 'review'
  | 'communication'
  | 'tooling'
  | 'process'
  | 'other';

/** Canonical timeline discriminator, plus the `namespace:verb` legacy form. */
export type TimelineEventKind =
  | 'capture'
  | 'task'
  | 'taskdone'
  | 'decision'
  | 'blocker'
  | 'requirement'
  | 'autopsy'
  | 'snapshot'
  | 'deadline'
  | 'project:start'
  | 'task:done'
  | 'blocker:found'
  | 'autopsy:run';

export type CaptureKind = 'note' | 'screenshot' | 'voice' | 'text' | 'image' | 'link' | 'file';

/* ------------------------------------------------------------------ */
/* Entities                                                            */
/* ------------------------------------------------------------------ */

export interface Project {
  id: string;
  name: string;
  description?: string;
  status: ProjectStatus;
  createdAt: string;
  deadlineAt?: string;
  tags: string[];
  ownerId?: string;

  /* --- roll-ups used by the Projects header ---------------------- */
  /** Display alias for `deadlineAt`. */
  deadline?: string;
  totalTasks?: number;
  doneTasks?: number;
  /** Count of unresolved blockers. */
  blockers?: number;
  resolvedBlockers?: number;
  avgBlockerResolveHours?: number;
  startedAt?: string;
  endedAt?: string;
}

export interface Capture {
  id: string;
  projectId: string;
  sourceText?: string;
  createdAt: string;
  aiStatus?: AIStatus;
  aiSource?: string;
  aiConfidence?: number;

  /**
   * Items extracted alongside the capture. Inlined (rather than referenced by
   * id) so a capture renders before it is attached to a project.
   *
   * Always present (possibly empty) so list views can iterate without guards.
   */
  tasks: Task[];
  requirements: Requirement[];
  deadlines: Deadline[];
  blockers: Blocker[];

  /* --- legacy / UI-facing fields --------------------------------- */
  /** Legacy discriminator (`note` | `screenshot` | `voice` | …). */
  type?: CaptureKind;
  title?: string;
  content?: string;
  /** Where the capture came from, e.g. `messmap`, `quick-capture`, a URL. */
  source?: string;
  url?: string;
  images: string[];
  tasksIds?: string[];
  requirementIds?: string[];
  dependencies?: Dependency[];
  summary?: string;
}

export interface Task {
  id: string;
  projectId: string;
  title: string;
  description?: string;
  status: TaskStatus;
  priority: TaskPriority;
  assigneeId?: string;
  /** Legacy display alias for `assigneeId`. */
  assignee?: string;
  dueAt?: string;
  /** Legacy display alias for `dueAt`. */
  dueDate?: string;
  createdAt: string;
  updatedAt: string;
  aiStatus?: AIStatus;
  aiSource?: string;
  aiConfidence?: number;

  /* --- dependency shorthands used by seed data ------------------- */
  blockedBy?: string[];
  dependsOn?: string[];
  tags?: string[];
}

export interface Requirement {
  id: string;
  projectId: string;
  title: string;
  description?: string;
  type?: RequirementType;
  status: RequirementStatus;
  priority: TaskPriority;
  category?: RequirementCategory;
  criticality?: RequirementCriticality;
  storyPoints?: number;
  createdAt: string;
  updatedAt: string;
  aiStatus?: AIStatus;
  aiSource?: string;
  aiConfidence?: number;

  /* --- legacy fields emitted by the demo AI provider ------------- */
  /** Full requirement sentence (pre-split into title/description). */
  statement?: string;
  /** Free-text provenance, e.g. originating project name. */
  source?: string;
}

export interface Finding {
  id: string;
  projectId: string;
  title: string;
  description?: string;
  severity: FindingSeverity;
  category?: FindingCategory;
  evidence?: string;
  suggestedFix?: string;
  createdAt: string;
  aiStatus?: AIStatus;
  aiSource?: string;
  aiConfidence?: number;

  /* --- Radar fields ---------------------------------------------- */
  type?: FindingType | LegacyFindingType;
  requirementId?: string;
  resolved?: boolean;
  resolvedNote?: string;
  resolvedAt?: string;
}

/** Read-only projection of {@link Finding} used by the Radar panels. */
export interface RadarFinding extends Finding {
  source?: string;
}

export interface ScreenshotCard {
  id: string;
  projectId: string;
  imageUrl?: string;
  caption?: string;
  tags: string[];
  createdAt: string;
  aiStatus?: AIStatus;
  aiSource?: string;
  aiConfidence?: number;

  /* --- fields produced by the screenshot parser ------------------ */
  title?: string;
  body?: string;
  captureId?: string;
  aiGenerated?: boolean;
  order?: number;
}

export interface Blocker {
  id: string;
  projectId: string;
  title: string;
  description?: string;
  severity: BlockerSeverity;
  resolved: boolean;
  taskId?: string;
  createdAt: string;
  resolvedAt?: string;
  aiStatus?: AIStatus;
  aiSource?: string;
  aiConfidence?: number;

  /* --- legacy fields --------------------------------------------- */
  status?: BlockerStatus;
  discoveredAt?: string;
  raisedBy?: string;
  /** Canonical source of truth; `status` is derived from it. */
  source?: string;
}

export interface Decision {
  id: string;
  projectId: string;
  title: string;
  rationale?: string;
  impact?: string;
  decidedById?: string;
  decidedAt: string;
  context?: string;
  aiStatus?: AIStatus;
  aiSource?: string;
  aiConfidence?: number;

  /* --- legacy display fields ------------------------------------- */
  /** Display alias for `decidedById`. */
  decidedBy?: string;
  alternatives?: string[];
  outcome?: string;
}

export interface ContextSnapshot {
  id: string;
  projectId: string;
  title: string;
  capturedAt: string;
  payload: {
    tasks: Task[];
    requirements: Requirement[];
    captures: Capture[];
    blockers: Blocker[];
    decisions: Decision[];
  };
  aiStatus?: AIStatus;
  aiSource?: string;
  aiConfidence?: number;

  /* --- fields rendered by the Contextos cards -------------------- */
  /** Display alias for `capturedAt`. */
  createdAt?: string;
  description?: string;
  summary?: string;
  /** Cached counts so cards do not recompute on every render. */
  taskCount?: number;
  requirementCount?: number;
  captureCount?: number;
  sourceCount?: number;
}

export interface Lesson {
  id: string;
  projectId?: string;
  title: string;
  body: string;
  tags: string[];
  /** Required: every producer sets it, and the cards colour-code on it. */
  impact: LessonImpact;
  createdAt: string;
  aiStatus?: AIStatus;
  aiSource?: string;
  aiConfidence?: number;

  /* --- fields rendered by the Lessons board ---------------------- */
  description?: string;
  content?: string;
  category?: LessonCategory;
  isInsight?: boolean;
  takeaway?: string;
  patterns?: string[];
}

export interface Insight {
  id: string;
  projectId?: string;
  title: string;
  body: string;
  tags?: string[];
  impact?: LessonImpact;
  createdAt: string;
  aiStatus?: AIStatus;
  aiSource?: string;
  aiConfidence?: number;

  /* --- fields rendered by the Insights board --------------------- */
  /** Required: every producer (autopsy + promotion) sets it. */
  description: string;
  /** 0-100 confidence/severity score. */
  aiScore: number;
  patternTags: string[];
  warningForNextProjects?: string;
  type?: string;
}

export interface TimelineEvent {
  id: string;
  projectId: string;
  kind: TimelineEventKind;
  title: string;
  occurredAt: string;
  timestamp?: string;
  refs?: Record<string, string>;
  actor?: string;
  aiStatus?: AIStatus;
  aiSource?: string;
  aiConfidence?: number;

  /* --- legacy fields --------------------------------------------- */
  description?: string;
  /** Display alias for `occurredAt`. */
  at?: string;
  meta?: Record<string, unknown>;
}

export interface Deadline {
  id: string;
  projectId: string;
  taskId?: string;
  title: string;
  dueAt: string;
  status: DeadlineStatus;
  assigneeId?: string;
  aiStatus?: AIStatus;
  aiSource?: string;
  aiConfidence?: number;

  /* --- legacy display field -------------------------------------- */
  date?: string;
}

export interface Dependency {
  id: string;
  projectId: string;
  fromTaskId: string;
  toTaskId: string;
  type: DependencyType;
  reason?: string;
  aiStatus?: AIStatus;
  aiSource?: string;
  aiConfidence?: number;

  /** Legacy alias for `type`. */
  kind?: DependencyKind;
}

export interface Note {
  id: string;
  projectId?: string;
  title: string;
  content: string;
  tags: string[];
  createdAt: string;
  updatedAt: string;
  aiStatus?: AIStatus;
  aiSource?: string;
  aiConfidence?: number;
}

/* ------------------------------------------------------------------ */
/* Settings & transient UI state                                       */
/* ------------------------------------------------------------------ */

export interface UserSettings {
  theme: 'light' | 'dark' | 'system';
  showOnboarding: boolean;
  aiEnabled: boolean;
  radarAutoRun: boolean;
  saveToDisk: boolean;
  confirmDestructive: boolean;
  telemetry: boolean;
  /** Default AI backend id (`demo` for the built-in rule engine). */
  aiProvider?: string;
}

export interface UIState {
  sidebarOpen: boolean;
  searchOpen: boolean;
  captureOpen: boolean;
  onboardingShown: boolean;
}

export interface Toast {
  id: string;
  kind: 'info' | 'success' | 'warning' | 'error';
  title: string;
  body?: string;
  undoAction?: () => void;
}
