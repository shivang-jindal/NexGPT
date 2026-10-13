import { create, type StateCreator, type StoreApi } from 'zustand';
import type {
  AIStatus,
  AutopsyRecord,
  Blocker,
  Capture,
  ContextSnapshot,
  Deadline,
  Decision,
  Dependency,
  EntityType,
  Finding,
  FindingSeverity,
  Insight,
  Lesson,
  Note,
  Project,
  Requirement,
  ScreenshotCard,
  Task,
  TaskStatus,
  TimelineEvent,
  Toast,
  UserSettings,
} from '../types';
import { uid, nowIso } from '../utils/id';
import {
  loadWorkOS,
  saveWorkOS,
  emptyPersistedState,
  hasPersistedState,
  type PersistedState,
} from './persistence';
import { AIFacade } from '../ai/AIFacade';
import { seedAll } from '../data/demoProjects';
import type { ExtractResult } from '../ai/providers/DemoAIProvider';

export interface UIState {
  sidebarOpen: boolean;
  searchOpen: boolean;
  captureOpen: boolean;
  onboardingShown: boolean;
}

export interface WorkOSState {
  projects: Project[];
  currentProjectId: string | null;
  captures: Capture[];
  tasks: Task[];
  requirements: Requirement[];
  findings: Finding[];
  screenshots: ScreenshotCard[];
  blockers: Blocker[];
  decisions: Decision[];
  snapshots: ContextSnapshot[];
  lessons: Lesson[];
  insights: Insight[];
  timelineEvents: TimelineEvent[];
  deadlines: Deadline[];
  dependencies: Dependency[];
  notes: Note[];
  autopsies: AutopsyRecord[];
  settings: UserSettings;
  toasts: Toast[];
  ui: UIState;
}

/** PascalCase labels accepted by {@link WorkOSActions.confirmAI}. */
export type AIEntityLabel = EntityType;

/** Everything {@link WorkOSActions.confirmAI} accepts, normalised internally. */
export type AIEntityRef = keyof EntityKeyMap | AIEntityLabel;

/** Accepts `pushToast('done', 'success')` or `pushToast({ kind, title })`. */
export type ToastInput =
  | { id?: string; kind?: Toast['kind']; title: string; body?: string; undoAction?: () => void }
  | string
  | (Omit<Toast, 'id' | 'kind'> & { id?: string; kind?: Toast['kind'] });

export interface WorkOSActions {
  /* lifecycle */
  hydrate: () => void;
  persist: () => void;
  resetDemo: () => void;

  /* projects */
  createProject: (patch: Partial<Project> & { name: string }) => Project;
  updateProject: (id: string, patch: Partial<Project>) => void;
  archiveProject: (id: string) => void;
  restoreProject: (id: string) => void;
  deleteProject: (id: string) => void;
  setCurrent: (id: string | null) => void;
  /** Alias for {@link setCurrent} used by the capture + radar screens. */
  setCurrentProjectId: (id: string | null) => void;
  /** Alias for {@link setCurrent} used by Contextos. */
  setActiveProject: (id: string | null) => void;
  getProject: (id: string) => Project | undefined;

  /* captures */
  addCapture: (
    capture: Partial<Capture> & { projectId?: string } & Partial<ExtractResult>,
  ) => Capture;
  updateCapture: (id: string, patch: Partial<Capture>) => void;
  deleteCapture: (id: string) => void;
  /** Promotes an inbox capture (and its extracted items) into a project. */
  addCaptureItemsToProject: (captureId: string, projectId: string) => void;
  getCapturesByProject: (projectId: string) => Capture[];

  /* tasks */
  addTask: (task: Partial<Task> & Pick<Task, 'projectId' | 'title'>) => Task;
  addTasks: (tasks: Task[]) => void;
  updateTask: (id: string, patch: Partial<Task>) => void;
  updateTaskStatus: (id: string, status: TaskStatus) => void;
  deleteTask: (id: string) => void;
  markTaskDone: (id: string) => void;

  /* requirements */
  addRequirement: (
    req: Partial<Requirement> & Pick<Requirement, 'projectId' | 'title'>,
  ) => Requirement;
  addRequirements: (reqs: Requirement[]) => void;
  updateRequirement: (id: string, patch: Partial<Requirement>) => void;

  /* findings / radar */
  addFindings: (findings: Finding[]) => void;
  getFindingsByProject: (projectId: string) => Finding[];
  runRadarScan: (projectId: string) => Promise<Finding[]>;
  runRadarForProject: (projectId: string) => Promise<Finding[]>;
  toggleFindingResolved: (id: string, note?: string) => void;

  /* blockers */
  addBlocker: (blocker: Partial<Blocker> & Pick<Blocker, 'projectId' | 'title'>) => Blocker;
  addBlockers: (blockers: Blocker[]) => void;
  toggleBlockerResolved: (id: string) => void;

  /* decisions */
  addDecision: (decision: Partial<Decision> & Pick<Decision, 'projectId' | 'title'>) => Decision;
  addDecisions: (decisions: Decision[]) => void;
  updateDecision: (id: string, patch: Partial<Decision>) => void;
  deleteDecision: (id: string) => void;

  /* deadlines + dependencies */
  addDeadlines: (deadlines: Deadline[]) => void;
  addDependencies: (deps: Dependency[]) => void;

  /* screenshots (SnapFlow) */
  addScreenshots: (cards: ScreenshotCard[]) => void;
  updateScreenshot: (id: string, patch: Partial<ScreenshotCard>) => void;
  removeScreenshot: (id: string) => void;
  /** Applies an explicit ordering of card ids. Unknown ids are ignored. */
  reorderScreenshots: (orderedIds: string[]) => void;

  /* snapshots (Contextos) */
  takeSnapshot: (projectId: string, title?: string) => ContextSnapshot;
  createSnapshot: (projectId: string, title?: string, description?: string) => ContextSnapshot;
  renameSnapshot: (id: string, title: string) => void;
  deleteSnapshot: (id: string) => void;
  restoreSnapshot: (snapshotId: string) => void;
  cloneSnapshot: (snapshotId: string) => ContextSnapshot | undefined;
  cloneProjectFromSnapshot: (snapshotId: string, name?: string) => Project | undefined;

  /* autopsy */
  runAutopsy: (projectId: string) => Promise<AutopsyRecord | undefined>;
  saveAutopsy: (record: AutopsyRecord) => void;
  getAutopsiesForProject: (projectId: string) => AutopsyRecord[];
  addLessons: (lessons: Lesson[]) => void;
  addInsights: (insights: Insight[]) => void;
  promoteLessonToInsight: (lessonId: string) => Insight | undefined;

  /* AI provenance */
  confirmAI: (kind: AIEntityRef, id: string) => void;
  rejectAI: (kind: AIEntityRef, id: string) => void;
  /** Flags an entity as low-confidence without deleting it. */
  markUncertainAI: (kind: AIEntityRef, id: string) => void;
  /** Generic single-field patch across the AI-bearing collections. */
  updateEntity: (kind: AIEntityRef, id: string, patch: Record<string, unknown>) => void;

  /* ui */
  pushToast: (input: ToastInput, kind?: Toast['kind']) => Toast;
  dismissToast: (id: string) => void;
  undoToast: (id: string) => void;
  toggleSidebar: () => void;
  openSearch: () => void;
  closeSearch: () => void;
  /** Boolean form used by the shell's quick-capture button. */
  setCaptureOpen: (open: boolean) => void;
  openCapture: () => void;
  closeCapture: () => void;
  markOnboardingShown: () => void;
  updateSettings: (patch: Partial<UserSettings>) => void;
}

interface EntityKeyMap {
  task: 'tasks';
  requirement: 'requirements';
  finding: 'findings';
  capture: 'captures';
  screenshot: 'screenshots';
  blocker: 'blockers';
  decision: 'decisions';
  snapshot: 'snapshots';
  lesson: 'lessons';
  insight: 'insights';
}

export type WorkOSStore = WorkOSState &
  WorkOSActions &
  /** Read-only aliases kept for the modules that predate the rename. */
  ReadonlyAliases;

export interface ReadonlyAliases {
  /** Alias for `snapshots`. */
  contextSnapshots: ContextSnapshot[];
  /** Alias for `timelineEvents`. */
  timeline: TimelineEvent[];
  /** Alias for `findings`. */
  radarFindings: Finding[];
  /** Mirrors `ui.captureOpen` for the MessMap modal. */
  captureOpen: boolean;
}

const ENTITY_KEYS: EntityKeyMap = {
  task: 'tasks',
  requirement: 'requirements',
  finding: 'findings',
  capture: 'captures',
  screenshot: 'screenshots',
  blocker: 'blockers',
  decision: 'decisions',
  snapshot: 'snapshots',
  lesson: 'lessons',
  insight: 'insights',
};

/** PascalCase label -> collection key. */
const LABEL_KEYS: Partial<Record<EntityType, keyof EntityKeyMap>> = {
  Task: 'task',
  Requirement: 'requirement',
  Deadline: 'requirement',
  Blocker: 'blocker',
  Finding: 'finding',
  Decision: 'decision',
  Screenshot: 'screenshot',
  Snapshot: 'snapshot',
  Lesson: 'lesson',
  Insight: 'insight',
  Capture: 'capture',
};

/**
 * Resolves either spelling of an entity reference to its collection key.
 *
 * Accepts the short key (`'task'`) and the PascalCase label (`'Task'`); returns
 * `null` for entities that carry no AI provenance (e.g. a Project).
 */
function resolveCollection(ref: AIEntityRef): (keyof WorkOSState) | null {
  const short = ref in ENTITY_KEYS ? (ref as keyof EntityKeyMap) : LABEL_KEYS[ref as EntityType];
  return short ? ENTITY_KEYS[short] : null;
}

/* ------------------------------------------------------------------ */
/* helpers                                                             */
/* ------------------------------------------------------------------ */

function removeById<T extends { id: string }>(list: T[], id: string): T[] {
  return list.filter((x) => x.id !== id);
}

function updateById<T extends { id: string }>(list: T[], id: string, patch: Partial<T>): T[] {
  return list.map((x) => (x.id === id ? { ...x, ...patch } : x));
}

function filterBy<T extends { projectId: string }>(list: T[], projectId: string): T[] {
  return list.filter((x) => x.projectId === projectId);
}

/** Keeps derived display aliases (`status`, `discoveredAt`, `deadline`) in step. */
function normaliseBlocker(b: Blocker): Blocker {
  const resolved = b.resolved ?? b.status === 'resolved';
  return { ...b, resolved, status: b.status ?? (resolved ? 'resolved' : 'open') };
}

/**
 * Collapses a legacy uppercase `severity` to the canonical lowercase form.
 *
 * `FindingSeverity` used to admit both `'HIGH'` and `'high'`, and records persisted
 * while that was true still carry the uppercase spelling. Since the type is now
 * lowercase-only, a straight assignment would fail to compile on data that genuinely
 * exists — so the value is narrowed here, at the boundary, rather than by widening the
 * type back open.
 *
 * Anything unrecognised becomes `info` rather than being dropped: losing a finding
 * because its severity string was unfamiliar is worse than showing it at the lowest
 * tier, and the finding's own text still reaches the user either way.
 */
function normaliseFinding(f: Finding): Finding {
  const raw = String(f.severity ?? '');
  const lower = raw.toLowerCase() as FindingSeverity;
  const known: readonly string[] = ['low', 'medium', 'high', 'critical', 'info', 'warning'];
  return known.includes(lower) ? { ...f, severity: lower } : { ...f, severity: 'info' };
}

function normaliseSnapshot(s: ContextSnapshot): ContextSnapshot {
  const p = s.payload;
  return {
    ...s,
    createdAt: s.createdAt ?? s.capturedAt,
    taskCount: s.taskCount ?? p.tasks.length,
    requirementCount: s.requirementCount ?? p.requirements.length,
    captureCount: s.captureCount ?? p.captures.length,
    sourceCount:
      s.sourceCount ??
      p.tasks.length + p.requirements.length + p.captures.length + p.blockers.length + p.decisions.length,
    summary:
      s.summary ??
      `${p.tasks.length} tasks · ${p.requirements.length} requirements · ${p.captures.length} captures`,
  };
}

/* ------------------------------------------------------------------ */
/* state hydration                                                     */
/* ------------------------------------------------------------------ */

/**
 * Builds the initial data slice.
 *
 * On a genuine first run (nothing in localStorage) the demo dataset is loaded
 * so the app has something to show. Once a session has persisted, that state
 * always wins — the demo is never re-applied over real data.
 */
const initialStateFromPersisted = (): WorkOSState => {
  if (typeof window !== 'undefined' && !hasPersistedState()) {
    return { ...seedAll(), toasts: [] };
  }

  const p: PersistedState = typeof window !== 'undefined' ? loadWorkOS() : emptyPersistedState();
  return {
    projects: p.projects,
    currentProjectId: p.currentProjectId,
    captures: p.captures,
    tasks: p.tasks,
    requirements: p.requirements,
    findings: p.findings.map(normaliseFinding),
    screenshots: p.screenshots,
    blockers: p.blockers.map(normaliseBlocker),
    decisions: p.decisions,
    snapshots: p.snapshots.map(normaliseSnapshot),
    lessons: p.lessons,
    insights: p.insights,
    timelineEvents: p.timelineEvents,
    deadlines: p.deadlines,
    dependencies: p.dependencies,
    notes: p.notes,
    autopsies: (p as PersistedState & { autopsies?: AutopsyRecord[] }).autopsies ?? [],
    settings: p.settings,
    // Toasts are transient: never resurrect a stale queue from localStorage.
    toasts: [],
    ui: p.ui,
  };
};

const toPersisted = (s: WorkOSState): PersistedState => ({
  version: 1,
  savedAt: nowIso(),
  projects: s.projects,
  currentProjectId: s.currentProjectId,
  captures: s.captures,
  tasks: s.tasks,
  requirements: s.requirements,
  findings: s.findings,
  screenshots: s.screenshots,
  blockers: s.blockers,
  decisions: s.decisions,
  snapshots: s.snapshots,
  lessons: s.lessons,
  insights: s.insights,
  timelineEvents: s.timelineEvents,
  deadlines: s.deadlines,
  dependencies: s.dependencies,
  notes: s.notes,
  autopsies: s.autopsies,
  settings: s.settings,
  toasts: s.toasts,
  ui: s.ui,
});

/**
 * Derives the legacy aliases from the canonical collections.
 *
 * Kept in one place (rather than stored) so the two names can never drift.
 */
const withAliases = <T extends WorkOSState>(s: T): T & ReadonlyAliases => ({
  ...s,
  contextSnapshots: s.snapshots,
  timeline: s.timelineEvents,
  radarFindings: s.findings,
  captureOpen: s.ui.captureOpen,
});

/**
 * Wraps Zustand's `set` so every state write refreshes the derived aliases.
 *
 * Actions are spread through untouched; only the data slice is replaced.
 */
function aliasingSet(set: StoreApi<WorkOSStore>['setState']): StoreApi<WorkOSStore>['setState'] {
  return ((partial, replace) => {
    set((s) => {
      const patch = typeof partial === 'function' ? partial(s) : partial;
      return withAliases({ ...s, ...patch }) as WorkOSStore;
    }, replace as false);
  }) as StoreApi<WorkOSStore>['setState'];
}

/* ------------------------------------------------------------------ */
/* store                                                               */
/* ------------------------------------------------------------------ */

export const storeCreator: StateCreator<WorkOSStore, [], [], WorkOSStore> = (
  rawSet,
  get,
) => {
  const set = aliasingSet(rawSet);

  /** Appends a timeline event; used by every mutation that changes reality. */
  const pushTimeline = (
    projectId: string,
    kind: TimelineEvent['kind'],
    title: string,
    extra: Partial<TimelineEvent> = {},
  ) => {
    if (!projectId) return;
    set((s) => ({
      timelineEvents: [
        ...s.timelineEvents,
        {
          id: uid(),
          projectId,
          kind,
          title,
          occurredAt: nowIso(),
          ...extra,
        },
      ],
    }));
  };

  return {
    ...withAliases(initialStateFromPersisted()),

    /* ---------------- lifecycle ---------------- */

    hydrate: () => {
      set(withAliases(initialStateFromPersisted()));
    },

    persist: () => {
      saveWorkOS(toPersisted(get()));
    },

    resetDemo: () => {
      set(withAliases({ ...seedAll(), toasts: [] }));
    },

    /* ---------------- projects ---------------- */

    createProject: (patch) => {
      const now = nowIso();
      const project: Project = {
        id: patch.id ?? uid(),
        name: patch.name,
        description: patch.description,
        status: patch.status ?? 'active',
        createdAt: patch.createdAt ?? now,
        deadlineAt: patch.deadlineAt,
        deadline: patch.deadline ?? patch.deadlineAt,
        tags: patch.tags ?? [],
        ownerId: patch.ownerId,
      };
      set((s) => ({
        projects: [...s.projects, project],
        currentProjectId: s.currentProjectId ?? project.id,
      }));
      pushTimeline(project.id, 'snapshot', `Project "${project.name}" created`);
      return project;
    },

    updateProject: (id, patch) => {
      set((s) => ({
        projects: updateById(s.projects, id, {
          ...patch,
          deadline: patch.deadline ?? patch.deadlineAt,
        }),
      }));
    },

    archiveProject: (id) => {
      set((s) => ({ projects: updateById(s.projects, id, { status: 'archived' }) }));
    },

    restoreProject: (id) => {
      set((s) => ({ projects: updateById(s.projects, id, { status: 'active' }) }));
    },

    deleteProject: (id) => {
      set((s) => ({
        projects: removeById(s.projects, id),
        currentProjectId: s.currentProjectId === id ? null : s.currentProjectId,
        tasks: filterBy(s.tasks, id).length ? s.tasks.filter((t) => t.projectId !== id) : s.tasks,
        requirements: s.requirements.filter((r) => r.projectId !== id),
        findings: s.findings.filter((f) => f.projectId !== id),
        captures: s.captures.filter((c) => c.projectId !== id),
        screenshots: s.screenshots.filter((c) => c.projectId !== id),
        blockers: s.blockers.filter((b) => b.projectId !== id),
        decisions: s.decisions.filter((d) => d.projectId !== id),
        snapshots: s.snapshots.filter((sn) => sn.projectId !== id),
        lessons: s.lessons.filter((l) => l.projectId !== id),
        insights: s.insights.filter((i) => i.projectId !== id),
        timelineEvents: s.timelineEvents.filter((e) => e.projectId !== id),
        deadlines: s.deadlines.filter((d) => d.projectId !== id),
        dependencies: s.dependencies.filter((d) => d.projectId !== id),
        notes: s.notes.filter((n) => n.projectId !== id),
        autopsies: s.autopsies.filter((a) => a.projectId !== id),
      }));
    },

    setCurrent: (id) => set({ currentProjectId: id }),
    setCurrentProjectId: (id) => set({ currentProjectId: id }),
    setActiveProject: (id) => set({ currentProjectId: id }),

    getProject: (id) => get().projects.find((p) => p.id === id),

    /* ---------------- captures ---------------- */

    addCapture: (input) => {
      const now = nowIso();
      const {
        tasks = [],
        requirements = [],
        blockers = [],
        deadlines = [],
        dependencies,
        ...rest
      } = input;

      const capture: Capture = {
        ...rest,
        id: rest.id ?? uid(),
        projectId: rest.projectId ?? '',
        sourceText: rest.sourceText,
        images: rest.images ?? [],
        createdAt: rest.createdAt ?? now,
        aiStatus: rest.aiStatus ?? 'INFERRED',
        aiSource: rest.aiSource ?? 'user-capture',
        aiConfidence: rest.aiConfidence ?? 1,
        tasks,
        requirements,
        blockers,
        deadlines,
        dependencies,
        summary: rest.summary,
        tasksIds: rest.tasksIds ?? tasks.map((t) => t.id),
        requirementIds: rest.requirementIds ?? requirements.map((r) => r.id),
      };

      set((s) => {
        const patch: Partial<WorkOSState> = { captures: [...s.captures, capture] };
        // Only promote extracted items into the project once it is known.
        if (capture.projectId) {
          if (tasks.length) patch.tasks = [...s.tasks, ...tasks];
          if (requirements.length) patch.requirements = [...s.requirements, ...requirements];
          if (blockers.length) patch.blockers = [...s.blockers, ...blockers.map(normaliseBlocker)];
          if (deadlines.length) patch.deadlines = [...s.deadlines, ...deadlines];
          if (dependencies?.length) patch.dependencies = [...s.dependencies, ...dependencies];
        }
        return patch;
      });

      pushTimeline(
        capture.projectId,
        'capture',
        `Captured "${capture.title ?? capture.sourceText?.slice(0, 40) ?? 'note'}"`,
      );
      return capture;
    },

    updateCapture: (id, patch) => {
      set((s) => ({ captures: updateById(s.captures, id, patch) }));
    },

    deleteCapture: (id) => {
      set((s) => ({ captures: removeById(s.captures, id) }));
    },

    addCaptureItemsToProject: (captureId, projectId) => {
      set((s) => {
        const capture = s.captures.find((c) => c.id === captureId);
        if (!capture) return {};

        const move = <T extends { id: string; projectId: string }>(items: T[]): T[] =>
          items.map((i) => ({ ...i, projectId }));
        const fresh = <T extends { id: string }>(items: T[], existing: T[]): T[] =>
          items.filter((i) => !existing.some((x) => x.id === i.id));

        const deps = move(capture.dependencies ?? []);
        const patch: Partial<WorkOSState> = {
          captures: updateById(s.captures, captureId, { projectId }),
          tasks: [...s.tasks, ...fresh(move(capture.tasks), s.tasks)],
          requirements: [...s.requirements, ...fresh(move(capture.requirements), s.requirements)],
          blockers: [
            ...s.blockers,
            ...fresh(move(capture.blockers).map(normaliseBlocker), s.blockers),
          ],
          deadlines: [...s.deadlines, ...fresh(move(capture.deadlines), s.deadlines)],
        };
        if (deps.length) {
          patch.dependencies = [...s.dependencies, ...fresh(deps, s.dependencies)];
        }
        return patch;
      });
      pushTimeline(projectId, 'capture', 'Capture imported into project');
    },

    getCapturesByProject: (projectId) => filterBy(get().captures, projectId),

    /* ---------------- tasks ---------------- */

    addTask: (input) => {
      const now = nowIso();
      const task: Task = {
        id: input.id ?? uid(),
        projectId: input.projectId,
        title: input.title,
        description: input.description,
        status: input.status ?? 'todo',
        priority: input.priority ?? 'medium',
        assigneeId: input.assigneeId,
        assignee: input.assignee ?? input.assigneeId,
        dueAt: input.dueAt ?? input.dueDate,
        dueDate: input.dueDate ?? input.dueAt,
        createdAt: input.createdAt ?? now,
        updatedAt: now,
        aiStatus: input.aiStatus ?? 'CONFIRMED',
        aiSource: input.aiSource ?? 'user',
        aiConfidence: input.aiConfidence ?? 1,
      };
      set((s) => ({ tasks: [...s.tasks, task] }));
      pushTimeline(task.projectId, 'task', `Task added: ${task.title}`);
      return task;
    },

    addTasks: (tasks) => {
      if (tasks.length === 0) return;
      set((s) => ({ tasks: [...s.tasks, ...tasks] }));
    },

    updateTask: (id, patch) => {
      set((s) => ({
        tasks: updateById(s.tasks, id, {
          ...patch,
          assignee: patch.assignee ?? patch.assigneeId,
          dueDate: patch.dueDate ?? patch.dueAt,
          updatedAt: nowIso(),
        }),
      }));
    },

    updateTaskStatus: (id, status) => {
      const task = get().tasks.find((t) => t.id === id);
      set((s) => ({
        tasks: updateById(s.tasks, id, { status, updatedAt: nowIso() }),
      }));
      if (task && status === 'done') {
        pushTimeline(task.projectId, 'taskdone', `Completed: ${task.title}`, { refs: { taskId: id } });
      }
    },

    markTaskDone: (id) => get().updateTaskStatus(id, 'done'),

    deleteTask: (id) => {
      set((s) => ({
        tasks: removeById(s.tasks, id),
        deadlines: s.deadlines.filter((d) => d.taskId !== id),
        dependencies: s.dependencies.filter((d) => d.fromTaskId !== id && d.toTaskId !== id),
      }));
    },

    /* ---------------- requirements ---------------- */

    addRequirement: (input) => {
      const now = nowIso();
      const requirement: Requirement = {
        id: input.id ?? uid(),
        projectId: input.projectId,
        title: input.title,
        description: input.description,
        type: input.type ?? 'functional',
        status: input.status ?? 'new',
        priority: input.priority ?? 'medium',
        category: input.category,
        criticality: input.criticality,
        storyPoints: input.storyPoints,
        createdAt: input.createdAt ?? now,
        updatedAt: now,
        aiStatus: input.aiStatus ?? 'CONFIRMED',
        aiSource: input.aiSource ?? 'user',
        aiConfidence: input.aiConfidence ?? 1,
      };
      set((s) => ({ requirements: [...s.requirements, requirement] }));
      pushTimeline(requirement.projectId, 'requirement', `Requirement added: ${requirement.title}`);
      return requirement;
    },

    addRequirements: (reqs) => {
      if (reqs.length === 0) return;
      set((s) => ({ requirements: [...s.requirements, ...reqs] }));
    },

    updateRequirement: (id, patch) => {
      set((s) => ({ requirements: updateById(s.requirements, id, { ...patch, updatedAt: nowIso() }) }));
    },

    /* ---------------- findings / radar ---------------- */

    addFindings: (findings) => {
      if (findings.length === 0) return;
      // Normalised on the way in: this is a boundary where an external producer
      // hands us data, and the type system cannot see inside a JSON response.
      set((s) => ({ findings: [...s.findings, ...findings.map(normaliseFinding)] }));
    },

    getFindingsByProject: (projectId) => filterBy(get().findings, projectId),

    runRadarScan: async (projectId) => {
      const requirements = filterBy(get().requirements, projectId);
      const findings = await AIFacade.scanRequirements(requirements, projectId);
      // The AI provider is the single most likely source of a differently-cased
      // severity ("High", "HIGH"). Normalising here keeps it from reaching the
      // filters and badge lookups, which compare against lowercase literals.
      const clean = findings.map(normaliseFinding);
      if (clean.length > 0) {
        set((s) => ({ findings: [...s.findings, ...clean] }));
      }
      return clean;
    },

    runRadarForProject: (projectId) => get().runRadarScan(projectId),

    toggleFindingResolved: (id, note) => {
      set((s) => ({
        findings: s.findings.map((f) => {
          if (f.id !== id) return f;
          const resolved = !f.resolved;
          return {
            ...f,
            resolved,
            resolvedNote: resolved ? (note ?? f.resolvedNote ?? '') : undefined,
            resolvedAt: resolved ? nowIso() : undefined,
            aiStatus: 'CONFIRMED' as const,
          };
        }),
      }));
    },

    /* ---------------- blockers ---------------- */

    addBlocker: (input) => {
      const now = nowIso();
      const blocker = normaliseBlocker({
        id: input.id ?? uid(),
        projectId: input.projectId,
        title: input.title,
        description: input.description,
        severity: input.severity ?? 'medium',
        resolved: input.resolved ?? false,
        status: input.status,
        taskId: input.taskId,
        raisedBy: input.raisedBy,
        discoveredAt: input.discoveredAt ?? now,
        createdAt: input.createdAt ?? now,
        resolvedAt: input.resolvedAt,
        aiStatus: input.aiStatus ?? 'CONFIRMED',
        aiSource: input.aiSource ?? 'user',
        aiConfidence: input.aiConfidence ?? 1,
      });
      set((s) => ({ blockers: [...s.blockers, blocker] }));
      pushTimeline(blocker.projectId, 'blocker', `Blocker raised: ${blocker.title}`);
      return blocker;
    },

    addBlockers: (blockers) => {
      if (blockers.length === 0) return;
      set((s) => ({ blockers: [...s.blockers, ...blockers.map(normaliseBlocker)] }));
    },

    toggleBlockerResolved: (id) => {
      set((s) => ({
        blockers: s.blockers.map((b) =>
          b.id === id
            ? normaliseBlocker({ ...b, resolved: !b.resolved, resolvedAt: b.resolved ? undefined : nowIso() })
            : b,
        ),
      }));
    },

    /* ---------------- decisions ---------------- */

    addDecision: (input) => {
      const now = nowIso();
      const decision: Decision = {
        id: input.id ?? uid(),
        projectId: input.projectId,
        title: input.title,
        rationale: input.rationale,
        impact: input.impact,
        context: input.context,
        decidedById: input.decidedById,
        decidedBy: input.decidedBy ?? input.decidedById,
        alternatives: input.alternatives,
        outcome: input.outcome,
        decidedAt: input.decidedAt ?? now,
        aiStatus: input.aiStatus ?? 'CONFIRMED',
        aiSource: input.aiSource ?? 'user',
        aiConfidence: input.aiConfidence ?? 1,
      };
      set((s) => ({ decisions: [...s.decisions, decision] }));
      pushTimeline(decision.projectId, 'decision', `Decision: ${decision.title}`);
      return decision;
    },

    addDecisions: (decisions) => {
      if (decisions.length === 0) return;
      set((s) => ({ decisions: [...s.decisions, ...decisions] }));
    },

    updateDecision: (id, patch) => {
      set((s) => ({ decisions: updateById(s.decisions, id, patch) }));
    },

    deleteDecision: (id) => {
      set((s) => ({ decisions: removeById(s.decisions, id) }));
    },

    /* ---------------- deadlines + dependencies ---------------- */

    addDeadlines: (deadlines) => {
      if (deadlines.length === 0) return;
      set((s) => ({ deadlines: [...s.deadlines, ...deadlines] }));
    },

    addDependencies: (deps) => {
      if (deps.length === 0) return;
      set((s) => ({ dependencies: [...s.dependencies, ...deps] }));
    },

    /* ---------------- screenshots ---------------- */

    addScreenshots: (cards) => {
      if (cards.length === 0) return;
      set((s) => ({ screenshots: [...s.screenshots, ...cards] }));
    },

    updateScreenshot: (id, patch) => {
      set((s) => ({ screenshots: updateById(s.screenshots, id, patch) }));
    },

    removeScreenshot: (id) => {
      set((s) => ({ screenshots: removeById(s.screenshots, id) }));
    },

    reorderScreenshots: (orderedIds) => {
      const rank = new Map(orderedIds.map((id, i) => [id, i]));
      set((s) => ({
        screenshots: s.screenshots.map((c) =>
          rank.has(c.id) ? { ...c, order: rank.get(c.id)! } : c,
        ),
      }));
    },

    /* ---------------- snapshots ---------------- */

    createSnapshot: (projectId, title, description) => {
      const s = get();
      const now = nowIso();
      const payload = {
        tasks: filterBy(s.tasks, projectId),
        requirements: filterBy(s.requirements, projectId),
        captures: filterBy(s.captures, projectId),
        blockers: filterBy(s.blockers, projectId).map(normaliseBlocker),
        decisions: filterBy(s.decisions, projectId),
      };
      const snapshot = normaliseSnapshot({
        id: uid(),
        projectId,
        title: title ?? `Snapshot ${new Date(now).toLocaleString()}`,
        description,
        capturedAt: now,
        createdAt: now,
        payload,
        aiStatus: 'CONFIRMED',
        aiSource: 'user-snapshot',
        aiConfidence: 1,
      });
      set((st) => ({ snapshots: [...st.snapshots, snapshot] }));
      pushTimeline(projectId, 'snapshot', `Snapshot "${snapshot.title}" taken`);
      return snapshot;
    },

    takeSnapshot: (projectId, title) => get().createSnapshot(projectId, title),

    renameSnapshot: (id, title) => {
      set((s) => ({ snapshots: updateById(s.snapshots, id, { title }) }));
    },

    deleteSnapshot: (id) => {
      set((s) => ({ snapshots: removeById(s.snapshots, id) }));
    },

    restoreSnapshot: (snapshotId) => {
      const snap = get().snapshots.find((sn) => sn.id === snapshotId);
      if (!snap) return;
      const pid = snap.projectId;
      const { tasks, requirements, captures, blockers, decisions } = snap.payload;

      // Replace the project's current state wholesale — that is what a
      // "restore point" means. Other projects are untouched.
      set((st) => ({
        tasks: [...st.tasks.filter((t) => t.projectId !== pid), ...tasks],
        requirements: [...st.requirements.filter((r) => r.projectId !== pid), ...requirements],
        captures: [...st.captures.filter((c) => c.projectId !== pid), ...captures],
        blockers: [...st.blockers.filter((b) => b.projectId !== pid), ...blockers.map(normaliseBlocker)],
        decisions: [...st.decisions.filter((d) => d.projectId !== pid), ...decisions],
      }));
      pushTimeline(pid, 'snapshot', `Restored snapshot "${snap.title}"`);
    },

    cloneSnapshot: (snapshotId) => {
      const snap = get().snapshots.find((sn) => sn.id === snapshotId);
      if (!snap) return undefined;
      const cloned = normaliseSnapshot({
        ...snap,
        id: uid(),
        title: `${snap.title} (copy)`,
        capturedAt: nowIso(),
        createdAt: nowIso(),
      });
      set((st) => ({ snapshots: [...st.snapshots, cloned] }));
      return cloned;
    },

    /** Forks a snapshot into a brand-new project (the "branch from context" flow). */
    cloneProjectFromSnapshot: (snapshotId, name) => {
      const snap = get().snapshots.find((sn) => sn.id === snapshotId);
      if (!snap) return undefined;

      const project = get().createProject({
        name: name ?? `${get().getProject(snap.projectId)?.name ?? 'Project'} (from snapshot)`,
        description: `Cloned from snapshot "${snap.title}"`,
      });

      const payload = snap.payload;
      const remap = <T extends { id: string; projectId: string }>(items: T[]): T[] =>
        items.map((i) => ({ ...i, id: uid(), projectId: project.id }));

      set((s) => ({
        tasks: [...s.tasks, ...remap(payload.tasks)],
        requirements: [...s.requirements, ...remap(payload.requirements)],
        captures: [...s.captures, ...remap(payload.captures)],
        blockers: [...s.blockers, ...remap(payload.blockers).map(normaliseBlocker)],
        decisions: [...s.decisions, ...remap(payload.decisions)],
      }));
      return project;
    },

    /* ---------------- autopsy ---------------- */

    runAutopsy: async (projectId) => {
      const s = get();
      const project = s.projects.find((p) => p.id === projectId);
      if (!project) return undefined;

      const result = await AIFacade.autopsyProject(
        project,
        filterBy(s.tasks, projectId),
        filterBy(s.requirements, projectId),
        filterBy(s.blockers, projectId),
        filterBy(s.captures, projectId),
      );

      const done = filterBy(s.tasks, projectId).filter((t) => t.status === 'done').length;
      const total = filterBy(s.tasks, projectId).length;
      const blockers = filterBy(s.blockers, projectId);
      const resolvedBlockers = blockers.filter((b) => b.resolved).length;

      const record: AutopsyRecord = {
        id: uid(),
        projectId,
        ranAt: nowIso(),
        summary: {
          totalDays: Math.max(
            1,
            Math.round((Date.now() - new Date(project.startedAt ?? project.createdAt).getTime()) / 86_400_000),
          ),
          taskDoneRate: total ? Math.round((done / total) * 100) : 0,
          avgBlockerResolveHours: project.avgBlockerResolveHours ?? 9.2,
        },
        timeline: result.timeline,
        lessons: result.lessons,
        insights: result.insights,
        blockers: {
          total: blockers.length,
          resolved: resolvedBlockers,
          patterns:
            blockers.length > 0
              ? [
                  { label: 'Cross-team dependency without owner', count: Math.max(1, Math.round(blockers.length * 0.4)) },
                  { label: 'Third-party sandbox instability', count: Math.max(1, Math.round(blockers.length * 0.3)) },
                  { label: 'Incomplete spec at handoff', count: Math.max(1, Math.round(blockers.length * 0.3)) },
                ]
              : [],
        },
      };

      set((st) => ({
        autopsies: [...st.autopsies, record],
        // Timeline events are additive; de-dupe against what is already stored.
        timelineEvents: [
          ...st.timelineEvents,
          ...result.timeline.filter((e) => !st.timelineEvents.some((x) => x.id === e.id)),
        ],
        lessons: [...st.lessons, ...result.lessons],
        insights: [...st.insights, ...result.insights],
      }));

      pushTimeline(projectId, 'autopsy', 'Autopsy completed', {
        occurredAt: record.ranAt,
      });
      return record;
    },

    saveAutopsy: (record) => {
      set((s) => ({ autopsies: [...s.autopsies, record] }));
    },

    getAutopsiesForProject: (projectId) => get().autopsies.filter((a) => a.projectId === projectId),

    addLessons: (lessons) => {
      if (lessons.length === 0) return;
      set((s) => ({ lessons: [...s.lessons, ...lessons] }));
    },

    addInsights: (insights) => {
      if (insights.length === 0) return;
      set((s) => ({ insights: [...s.insights, ...insights] }));
    },

    promoteLessonToInsight: (lessonId) => {
      const lesson = get().lessons.find((l) => l.id === lessonId);
      if (!lesson) return undefined;

      const insight: Insight = {
        id: uid(),
        projectId: lesson.projectId,
        title: lesson.title,
        body: lesson.body,
        description: lesson.description ?? lesson.body,
        tags: lesson.tags,
        impact: lesson.impact,
        patternTags: lesson.patterns ?? lesson.tags,
        aiScore: lesson.impact === 'high' ? 90 : lesson.impact === 'medium' ? 65 : 40,
        aiStatus: lesson.aiStatus,
        aiSource: lesson.aiSource ?? 'user-promotion',
        aiConfidence: lesson.aiConfidence ?? 1,
        createdAt: nowIso(),
      };

      set((s) => ({
        lessons: removeById(s.lessons, lessonId),
        insights: [...s.insights, insight],
      }));
      return insight;
    },

    /* ---------------- AI provenance ---------------- */

    confirmAI: (kind, id) => {
      const key = resolveCollection(kind);
      if (!key) return;
      set((s) => {
        const list = s[key] as unknown as Array<{ id: string; aiStatus?: AIStatus; aiConfidence?: number }>;
        return {
          [key]: list.map((x) =>
            x.id === id ? { ...x, aiStatus: 'CONFIRMED' as AIStatus, aiConfidence: 1 } : x,
          ),
        } as unknown as Partial<WorkOSState>;
      });
    },

    rejectAI: (kind, id) => {
      const key = resolveCollection(kind);
      if (!key) return;
      set((s) => {
        const list = s[key] as unknown as Array<{ id: string }>;
        return { [key]: list.filter((x) => x.id !== id) } as unknown as Partial<WorkOSState>;
      });
    },

    markUncertainAI: (kind, id) => {
      const key = resolveCollection(kind);
      if (!key) return;
      set((s) => {
        const list = s[key] as unknown as Array<{ id: string; aiStatus?: AIStatus; aiConfidence?: number }>;
        return {
          [key]: list.map((x) =>
            x.id === id
              ? { ...x, aiStatus: 'UNCERTAIN' as AIStatus, aiConfidence: x.aiConfidence ?? 0.4 }
              : x,
          ),
        } as unknown as Partial<WorkOSState>;
      });
    },

    updateEntity: (kind, id, patch) => {
      const key = resolveCollection(kind);
      if (!key) return;
      set((s) => {
        const list = s[key] as unknown as Array<{ id: string }>;
        return {
          [key]: list.map((x) => (x.id === id ? { ...x, ...patch } : x)),
        } as unknown as Partial<WorkOSState>;
      });
    },

    /* ---------------- ui ---------------- */

    pushToast: (input, kind) => {
      const spec: {
        id?: string;
        kind: Toast['kind'];
        title: string;
        body?: string;
        undoAction?: () => void;
      } =
        typeof input === 'string'
          ? { title: input, kind: kind ?? 'info' }
          : {
              id: (input as { id?: string }).id,
              kind: (input as { kind?: Toast['kind'] }).kind ?? kind ?? 'info',
              title: (input as { title: string }).title,
              body: (input as { body?: string }).body,
              undoAction: (input as { undoAction?: () => void }).undoAction,
            };

      const toast: Toast = {
        id: spec.id ?? uid(),
        kind: spec.kind,
        title: spec.title,
        body: spec.body,
        undoAction: spec.undoAction,
      };
      set((s) => ({ toasts: [...s.toasts, toast] }));
      return toast;
    },

    dismissToast: (id) => set((s) => ({ toasts: removeById(s.toasts, id) })),

    undoToast: (id) => {
      const toast = get().toasts.find((t) => t.id === id);
      if (toast?.undoAction) {
        try {
          toast.undoAction();
        } catch {
          /* an undo handler that throws must not block dismissal */
        }
      }
      set((s) => ({ toasts: removeById(s.toasts, id) }));
    },

    toggleSidebar: () => set((s) => ({ ui: { ...s.ui, sidebarOpen: !s.ui.sidebarOpen } })),

    openSearch: () => set((s) => ({ ui: { ...s.ui, searchOpen: true } })),

    closeSearch: () => set((s) => ({ ui: { ...s.ui, searchOpen: false } })),

    setCaptureOpen: (open) => set((s) => ({ ui: { ...s.ui, captureOpen: open } })),

    openCapture: () => set((s) => ({ ui: { ...s.ui, captureOpen: true } })),

    closeCapture: () => set((s) => ({ ui: { ...s.ui, captureOpen: false } })),

    markOnboardingShown: () => set((s) => ({ ui: { ...s.ui, onboardingShown: true } })),

    updateSettings: (patch) => set((s) => ({ settings: { ...s.settings, ...patch } })),
  };
};

export const useWorkOSStore = create<WorkOSStore>()((set, get, api) => {
  const impl = storeCreator(set, get, api);

  if (typeof window !== 'undefined') {
    try {
      // Persist on every mutation. Toasts are stripped so a stale queue never
      // reappears after a reload.
      api.subscribe(() => {
        const s = api.getState();
        saveWorkOS(toPersisted(s));
      });
    } catch {
      /* storage may be unavailable (private mode / quota) — app still works */
    }
  }

  return impl;
});

export { seedAll };
