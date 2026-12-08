import { adoptLegacyState, scopedKey } from './storageScope';
import type {
  AutopsyRecord,
  Blocker,
  Capture,
  ContextSnapshot,
  Deadline,
  Decision,
  Dependency,
  Finding,
  Insight,
  Lesson,
  Note,
  Project,
  Requirement,
  ScreenshotCard,
  Task,
  TimelineEvent,
  Toast,
  UIState,
  UserSettings,
} from '../types';

/**
 * Namespaced per account. A fixed key would let a second operator signing in
 * on this machine inherit the first operator's records.
 */
const storageKey = (): string => scopedKey('workos::v1');
const SCHEMA_VERSION = 1;

export interface PersistedState {
  version: number;
  savedAt: string;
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

export const DEFAULT_SETTINGS: UserSettings = {
  theme: 'system',
  showOnboarding: true,
  aiEnabled: true,
  radarAutoRun: false,
  saveToDisk: false,
  confirmDestructive: true,
  telemetry: false,
  aiProvider: 'demo',
};

export function emptyPersistedState(): PersistedState {
  return {
    version: SCHEMA_VERSION,
    savedAt: new Date().toISOString(),
    projects: [],
    currentProjectId: null,
    captures: [],
    tasks: [],
    requirements: [],
    findings: [],
    screenshots: [],
    blockers: [],
    decisions: [],
    snapshots: [],
    lessons: [],
    insights: [],
    timelineEvents: [],
    deadlines: [],
    dependencies: [],
    notes: [],
    autopsies: [],
    settings: { ...DEFAULT_SETTINGS },
    toasts: [],
    ui: {
      sidebarOpen: true,
      searchOpen: false,
      captureOpen: false,
      onboardingShown: false,
    },
  };
}

function hasWindow(): boolean {
  return typeof window !== 'undefined' && typeof window.localStorage !== 'undefined';
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const COLLECTION_KEYS: readonly (keyof PersistedState)[] = [
  'projects',
  'captures',
  'tasks',
  'requirements',
  'findings',
  'screenshots',
  'blockers',
  'decisions',
  'snapshots',
  'lessons',
  'insights',
  'timelineEvents',
  'deadlines',
  'dependencies',
  'notes',
  'autopsies',
  'toasts',
];

/** Rejects corrupted backups before they can replace a usable local dataset. */
function hasValidPersistedShape(value: Record<string, unknown>): boolean {
  if (value.ui !== undefined && !isRecord(value.ui)) return false;
  if (value.settings !== undefined && !isRecord(value.settings)) return false;
  return COLLECTION_KEYS.every((key) => value[key] === undefined || Array.isArray(value[key]));
}

/**
 * Parses persisted JSON, filling any key that is absent (or `undefined`) from
 * {@link emptyPersistedState}. This is what makes a schema bump survivable:
 * old payloads gain new collections instead of yielding `undefined`.
 */
function safeParse(raw: string): PersistedState | null {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    if (!hasValidPersistedShape(parsed as Record<string, unknown>)) return null;

    const base = emptyPersistedState();
    const merged: PersistedState = {
      ...base,
      ...(parsed as Partial<PersistedState>),
    };

    // Top-level collections: replace anything absent or null with the default.
    const record = merged as unknown as Record<string, unknown>;
    const baseRecord = base as unknown as Record<string, unknown>;
    for (const key of Object.keys(base) as (keyof PersistedState)[]) {
      if (record[key] === undefined || record[key] === null) {
        record[key] = baseRecord[key];
      }
    }

    // `ui` and `settings` are nested objects: merge key-by-key.
    merged.ui = { ...base.ui, ...(merged.ui ?? {}) };
    merged.settings = { ...base.settings, ...(merged.settings ?? {}) };
    merged.version = SCHEMA_VERSION;
    return merged;
  } catch {
    return null;
  }
}

/** Toasts hold callbacks, which cannot survive JSON. Persist them stripped. */
function safeStringify(state: PersistedState): string {
  const storable: PersistedState = {
    ...state,
    // Tolerate a missing or partial state. `toasts` in particular is absent
    // from the on-disk snapshot written by Settings -> "Save everything now",
    // so a bare `state.toasts.map()` threw and made every restore fail silently.
    // This function is called "safe" because it may receive data it did not
    // itself produce.
    toasts: Array.isArray(state.toasts)
      ? state.toasts.map((t) => ({ id: t.id, kind: t.kind, title: t.title, body: t.body }))
      : [],
  };
  return JSON.stringify(storable);
}

/** True when a previous session has written state to localStorage. */
export function hasPersistedState(): boolean {
  if (!hasWindow()) return false;
  try {
    return window.localStorage.getItem(storageKey()) != null;
  } catch {
    return false;
  }
}

export function loadWorkOS(): PersistedState {
  if (!hasWindow()) return emptyPersistedState();
  try {
    // On the first load for an account, claim any pre-sign-in data: that state
    // has no account attribution, so it belongs to whoever signed in first on
    // this machine. `adoptLegacyState` no-ops once the account has its own
    // bucket, which stops a later load from resurrecting stale records.
    adoptLegacyState('workos::v1');

    const raw = window.localStorage.getItem(storageKey());
    if (!raw) return emptyPersistedState();
    return safeParse(raw) ?? emptyPersistedState();
  } catch {
    return emptyPersistedState();
  }
}

export function saveWorkOS(state: PersistedState | Record<string, unknown>): boolean {
  if (!hasWindow()) return false;
  try {
    const toStore = {
      ...(state as PersistedState),
      version: SCHEMA_VERSION,
      savedAt: new Date().toISOString(),
    };
    window.localStorage.setItem(storageKey(), safeStringify(toStore));
    return true;
  } catch {
    // Quota exceeded or storage disabled: fail quietly, in-memory state is
    // still authoritative for this session.
    return false;
  }
}

export function clearWorkOS(): boolean {
  if (!hasWindow()) return false;
  try {
    window.localStorage.removeItem(storageKey());
    return true;
  } catch {
    return false;
  }
}

/**
 * Writes a previously exported snapshot back into localStorage.
 *
 * Exists because "save to disk" and "load from disk" have to agree on shape.
 * `saveWorkOS` adds `version`/`savedAt`, and the snapshot written by the
 * Settings page adds its own `savedAt`; both are dropped here so a restored
 * state is not carrying a stale timestamp from whenever it was exported.
 *
 * Deliberately does NOT touch in-memory state — call `hydrate()` afterwards to
 * pick the new value up. Keeping the two steps separate means a failed write
 * cannot leave the store and storage disagreeing.
 *
 * Returns false if storage rejected the write, so callers can report honestly
 * instead of claiming a restore that did not happen.
 */
export function restoreWorkOS(snapshot: Record<string, unknown>): boolean {
  if (!hasWindow()) return false;
  const { savedAt: _savedAt, version: _version, ...rest } = snapshot;
  // Merge over the empty defaults so a snapshot that omits a key (the
  // on-disk format has no `toasts`) still produces a complete, valid state
  // rather than failing on the first missing field.
  const candidate = { ...emptyPersistedState(), ...(rest as Partial<PersistedState>) };
  const validated = safeParse(JSON.stringify(candidate));
  if (!validated) return false;
  return saveWorkOS(validated);
}
