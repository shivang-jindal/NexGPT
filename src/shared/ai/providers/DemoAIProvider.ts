import type {
  AIStatus,
  Blocker,
  Capture,
  Deadline,
  DeadlineStatus,
  Dependency,
  Finding,
  FindingCategory,
  FindingSeverity,
  FindingType,
  Insight,
  Lesson,
  LessonImpact,
  Project,
  Requirement,
  RequirementCriticality,
  RequirementType,
  ScreenshotCard,
  Task,
  TaskPriority,
  TaskStatus,
  TimelineEvent,
} from '../../types';
import { uid, nowIso } from '../../utils/id';
import { addDays, parseISO, isDate } from 'date-fns';

/* ------------------------------------------------------------------ */
/* AI provenance simulation                                            */
/* ------------------------------------------------------------------ */

/**
 * Deterministic-ish rotation of AI statuses so the UI always has a mix of
 * confirmed / inferred / uncertain badges to render.
 */
const STATUS_CYCLE: AIStatus[] = ['CONFIRMED', 'INFERRED', 'UNCERTAIN', 'CONFIRMED'];
let statusCounter = 0;

function nextStatus(): AIStatus {
  const s = STATUS_CYCLE[statusCounter % STATUS_CYCLE.length];
  statusCounter++;
  return s;
}

function confidenceFor(status: AIStatus): number {
  switch (status) {
    case 'CONFIRMED':
      return 0.9 + Math.random() * 0.09;
    case 'INFERRED':
      return 0.5 + Math.random() * 0.35;
    default:
      return 0.2 + Math.random() * 0.35;
  }
}

function aiField(source = 'demo-rule-engine') {
  const aiStatus = nextStatus();
  return { aiStatus, aiSource: source, aiConfidence: confidenceFor(aiStatus) };
}

/* ------------------------------------------------------------------ */
/* Text parsing helpers                                                */
/* ------------------------------------------------------------------ */

function splitLines(text: string): string[] {
  return text
    .split(/[\r\n]+/)
    .map((l) => l.trim())
    .filter(Boolean);
}

/** Bulleted lines, or any line long enough to look like a real statement. */
function candidateLines(text: string): string[] {
  const lines = splitLines(text);
  const bullets = lines.filter((l) => /^[-*•\d).]/.test(l) || l.length > 20);
  return bullets.length > 0 ? bullets : lines;
}

const MONTHS = [
  'january',
  'february',
  'march',
  'april',
  'may',
  'june',
  'july',
  'august',
  'september',
  'october',
  'november',
  'december',
];

const NOON = 12;

/** Best-effort date extraction. Returns an ISO string anchored at local noon. */
function detectDate(line: string): string | null {
  const iso = line.match(/(\d{4}-\d{2}-\d{2})/);
  if (iso) return `${iso[1]}T${NOON}:00:00.000Z`;

  const written = line.match(
    /\b(january|february|march|april|may|june|july|august|september|october|november|december)\s+(\d{1,2})(st|nd|rd|th)?,?\s*(\d{4})?/i,
  );
  if (written) {
    const month = MONTHS.indexOf(written[1].toLowerCase());
    const day = parseInt(written[2], 10);
    const year = written[4] ? parseInt(written[4], 10) : new Date().getFullYear();
    return new Date(Date.UTC(year, month, day, NOON, 0, 0)).toISOString();
  }

  const atNoon = (d: Date) => {
    const c = new Date(d);
    c.setHours(NOON, 0, 0, 0);
    return c.toISOString();
  };

  if (/\btoday\b/i.test(line)) return atNoon(new Date());
  if (/\btomorrow\b/i.test(line)) return atNoon(addDays(new Date(), 1));
  if (/\bnext week\b/i.test(line)) return atNoon(addDays(new Date(), 7));
  return null;
}

function inferPriority(line: string): TaskPriority {
  if (/\b(urgent|critical|asap|must|blocker|p0)\b/i.test(line)) return 'urgent';
  if (/\b(high|soon|important|should|p1)\b/i.test(line)) return 'high';
  if (/\b(medium|next|eventually)\b/i.test(line)) return 'medium';
  return 'low';
}

function inferTaskStatus(line: string): TaskStatus {
  if (/\b(done|completed|finished|shipped)\b/i.test(line)) return 'done';
  if (/\b(blocked|stuck|waiting|on hold)\b/i.test(line)) return 'blocked';
  if (/\b(review|qa|verify)\b/i.test(line)) return 'review';
  if (/\b(progress|working|doing|started|in flight)\b/i.test(line)) return 'in_progress';
  return 'todo';
}

function inferRequirementType(line: string): RequirementType {
  if (/\b(performance|latency|throughput|scalab)\b/i.test(line)) return 'performance';
  if (/\b(security|auth|permission|encrypt|gdpr|compliance)\b/i.test(line)) return 'security';
  if (/\b(a11y|accessib|usability|ux)\b/i.test(line)) return 'usability';
  if (/\b(kpi|okr|revenue|roi|goal|strategy)\b/i.test(line)) return 'business';
  return 'functional';
}

function inferCriticality(line: string): RequirementCriticality {
  if (/\b(must|required|mandatory|critical|essential|shall)\b/i.test(line)) return 'must';
  if (/\b(should|important|recommended)\b/i.test(line)) return 'should';
  if (/\b(could|nice|optional|maybe)\b/i.test(line)) return 'could';
  return 'wont';
}

function inferSeverity(line: string): Blocker['severity'] {
  if (/\b(legal|security|data loss|outage)\b/i.test(line)) return 'critical';
  if (/\b(blocker|blocked|no longer possible)\b/i.test(line)) return 'high';
  if (/\b(delay|slow|wait)\b/i.test(line)) return 'medium';
  return 'low';
}

function deadlineStatusFor(dateStr: string): DeadlineStatus {
  try {
    const d = parseISO(dateStr);
    if (!isDate(d) || Number.isNaN(d.getTime())) return 'on_track';
    const diffDays = (d.getTime() - Date.now()) / 86_400_000;
    if (diffDays < 0) return 'missed';
    if (diffDays < 1) return 'met';
    if (diffDays < 3) return 'at_risk';
    return 'on_track';
  } catch {
    return 'on_track';
  }
}

const pick = <T,>(arr: readonly T[], i: number): T => arr[((i % arr.length) + arr.length) % arr.length];

/* ------------------------------------------------------------------ */
/* Provider contract                                                   */
/* ------------------------------------------------------------------ */

export interface ExtractResult {
  tasks: Task[];
  requirements: Requirement[];
  blockers: Blocker[];
  deadlines: Deadline[];
  dependencies: Dependency[];
  /** Human-readable one-liner shown under the extraction result. */
  summary: string;
}

export interface AutopsyDelta {
  timeline: TimelineEvent[];
  lessons: Lesson[];
  insights: Insight[];
}

export interface AIProvider {
  extractFromText(
    text: string,
    imageUrls?: string[],
    projectName?: string,
    projectId?: string,
  ): Promise<ExtractResult>;
  scanRequirements(requirements: Requirement[], projectId?: string): Promise<Finding[]>;
  autopsyProject(
    project: Project,
    tasks: Task[],
    requirements: Requirement[],
    blockers: Blocker[],
    captures: Capture[],
  ): Promise<AutopsyDelta>;
  parseScreenshot(
    image: unknown,
    projectId?: string,
    captureId?: string,
  ): Promise<ScreenshotCard[]>;
}

/* ------------------------------------------------------------------ */
/* Demo provider                                                      */
/* ------------------------------------------------------------------ */

const REQUIREMENT_PREFIXES = [
  'System shall',
  'Users must be able to',
  'The product should',
  'Must support',
  'We need to',
  'It is required that',
] as const;

const BLOCKER_TITLES = [
  'Waiting on external API access',
  'Design assets not finalised',
  'Awaiting stakeholder review',
  'Environment not provisioned',
  'Dependency version conflict',
] as const;

const SCREENSHOT_TITLES = [
  'Header navigation structure',
  'Form layout with labelled fields',
  'Dashboard widget overview',
  'Settings panel',
  'Confirmation dialog',
  'Footer link groups',
  'Paginated data table',
] as const;

const SCREENSHOT_BODIES = [
  'Top navigation with primary actions right-aligned and brand mark left.',
  'Labelled inputs with inline validation hints and a primary call to action.',
  'Grid of summary cards above a chart and a recent-activity feed.',
  'Two-column preferences layout: categories left, form sections right.',
  'Modal with heading, destructive-action copy, and two buttons.',
  'Footer with legal links, secondary navigation groups and copyright.',
  'Paginated table with sortable headers, row actions and a toolbar search.',
] as const;

const LESSON_TEMPLATES: ReadonlyArray<{
  title: string;
  body: string;
  category: NonNullable<Lesson['category']>;
  impact: LessonImpact;
}> = [
  {
    title: 'Slice large tasks into 1-2 day deliverables',
    body: 'Items spanning more than two days spent longer in review and reported less progress. Smaller slices kept status honest and simplified stand-ups.',
    category: 'planning',
    impact: 'high',
  },
  {
    title: 'Write acceptance criteria before work starts',
    body: 'Items without a measurable definition of done took roughly twice as long to review. A concrete example removed most of the back-and-forth.',
    category: 'process',
    impact: 'high',
  },
  {
    title: 'Every blocker needs an owner and an ETA',
    body: 'Unowned blockers stayed open far longer. Assigning an owner and a target date at detection time cut the tail dramatically.',
    category: 'communication',
    impact: 'high',
  },
  {
    title: 'Resolve ambiguous requirements in the first week',
    body: 'Ambiguous wording surfaced as rework two sprints later. A ten-minute clarification upfront saved hours of downstream effort.',
    category: 'review',
    impact: 'medium',
  },
  {
    title: 'Snapshot context before milestone reviews',
    body: 'Taking a snapshot before each review created a restore point that made scope discussions recoverable instead of lost.',
    category: 'process',
    impact: 'medium',
  },
  {
    title: 'Map cross-team dependencies during planning',
    body: 'Hidden dependencies between teams caused cascading slips. Surfacing them while the buffer was still large kept the date realistic.',
    category: 'planning',
    impact: 'medium',
  },
];

/**
 * Deterministic, dependency-free "AI" used by the app out of the box.
 *
 * It is a rule engine over pasted text, not a model. Swap in a real provider by
 * implementing {@link AIProvider} and calling `AIFacade.setProvider`.
 */
export class DemoAIProvider implements AIProvider {
  async extractFromText(
    text: string,
    imageUrls: string[] = [],
    projectName = 'Untitled',
    projectId = 'tmp-project',
  ): Promise<ExtractResult> {
    const lines = splitLines(text);
    const items = candidateLines(text);

    const nTasks = Math.min(6, Math.max(3, Math.ceil(items.length * 0.6) || 4));
    const nReqs = Math.min(5, Math.max(2, Math.ceil(items.length * 0.35) || 2));
    const nBlockers = Math.min(3, Math.max(1, Math.ceil(items.length * 0.12) || 1));

    const tasks: Task[] = [];
    for (let i = 0; i < nTasks; i++) {
      const line = pick(items, i);
      const clean = line.replace(/^[-*•\d).]+\s*/, '');
      const title = clean.slice(0, 120) || `Task ${i + 1} for ${projectName}`;
      const now = nowIso();
      tasks.push({
        id: uid(),
        projectId,
        title,
        description: clean.length > 120 ? clean : undefined,
        status: inferTaskStatus(line),
        priority: inferPriority(line),
        dueAt: detectDate(line) ?? undefined,
        createdAt: now,
        updatedAt: now,
        ...aiField('demo:extract:text'),
      });
    }

    const requirements: Requirement[] = [];
    for (let i = 0; i < nReqs; i++) {
      const line = pick(items, i + Math.floor(items.length / 3));
      const body = line.replace(/^[-*•\d).]+\s*/, '').slice(0, 140);
      const statement = `${pick(REQUIREMENT_PREFIXES, i)} ${body}`;
      const now = nowIso();
      requirements.push({
        id: uid(),
        projectId,
        title: body.length > 80 ? `${body.slice(0, 77)}…` : body || `Requirement ${i + 1}`,
        description: body,
        statement,
        type: inferRequirementType(line),
        category: inferRequirementType(line),
        criticality: inferCriticality(line),
        priority: inferPriority(line),
        status: 'new',
        source: projectName,
        createdAt: now,
        updatedAt: now,
        ...aiField('demo:extract:reqs'),
      });
    }

    const blockers: Blocker[] = [];
    for (let i = 0; i < nBlockers; i++) {
      const now = nowIso();
      const line = items[i] ?? '';
      blockers.push({
        id: uid(),
        projectId,
        taskId: tasks[i % tasks.length]?.id,
        title: pick(BLOCKER_TITLES, i),
        description: `Identified from capture: "${line.slice(0, 100)}"`,
        severity: inferSeverity(line),
        resolved: false,
        status: 'open',
        discoveredAt: now,
        createdAt: now,
        ...aiField('demo:extract:blockers'),
      });
    }

    const deadlines: Deadline[] = [];
    for (const t of tasks) {
      if (!t.dueAt) continue;
      deadlines.push({
        id: uid(),
        projectId,
        taskId: t.id,
        title: `Deadline: ${t.title}`,
        dueAt: t.dueAt,
        status: deadlineStatusFor(t.dueAt),
      });
    }
    if (deadlines.length === 0) {
      const future = addDays(new Date(), 7);
      future.setHours(NOON, 0, 0, 0);
      deadlines.push({
        id: uid(),
        projectId,
        title: `${projectName} milestone`,
        dueAt: future.toISOString(),
        status: 'on_track',
      });
    }

    const dependencies: Dependency[] = [];
    for (let i = 1; i < tasks.length; i += 2) {
      dependencies.push({
        id: uid(),
        projectId,
        fromTaskId: tasks[i - 1].id,
        toTaskId: tasks[i].id,
        type: 'blocks',
      });
    }

    const images = imageUrls.filter(Boolean);
    const summary =
      `Parsed ${lines.length} line${lines.length === 1 ? '' : 's'} from "${projectName}": ` +
      `${tasks.length} task${tasks.length === 1 ? '' : 's'}, ` +
      `${requirements.length} requirement${requirements.length === 1 ? '' : 's'}, ` +
      `${blockers.length} blocker${blockers.length === 1 ? '' : 's'}` +
      (images.length ? `, ${images.length} image${images.length === 1 ? '' : 's'}` : '') +
      '.';

    return { tasks, requirements, blockers, deadlines, dependencies, summary };
  }

  async scanRequirements(requirements: Requirement[], projectId = 'tmp-project'): Promise<Finding[]> {
    if (requirements.length === 0) return [];

    const targetCount = Math.min(5, Math.max(2, Math.ceil(requirements.length * 0.8)));
    const types: FindingType[] = ['gap', 'conflict', 'ambiguity', 'risk', 'missing'];
    const severities: FindingSeverity[] = ['low', 'medium', 'high', 'critical'];

    const describe: Record<FindingType, { title: string; category: FindingCategory; body: (r: Requirement) => string }> = {
      gap: {
        title: 'Coverage gap around this requirement',
        category: 'scope-gap',
        body: (r) =>
          `"${label(r)}" references capability that no other requirement covers. Consider adding a companion requirement.`,
      },
      conflict: {
        title: 'Possible conflict with adjacent requirements',
        category: 'other',
        body: (r) =>
          `Criticality "${r.criticality ?? 'unset'}" on "${label(r)}" may contradict lower-priority items in the same area.`,
      },
      ambiguity: {
        title: 'Ambiguous wording needs a test of success',
        category: 'other',
        body: (r) => `"${label(r)}" contains terms with no measurable definition. Define the acceptance check.`,
      },
      risk: {
        title: 'Delivery risk from unstated dependency',
        category: 'risk',
        body: (r) =>
          `"${label(r)}" implies integration or access that is not listed in scope. Confirm the owner and vendor.`,
      },
      missing: {
        title: 'Missing supporting requirement',
        category: 'scope-gap',
        body: (r) => `Nothing specifies error handling or failure behaviour for "${label(r)}".`,
      },
    };

    const findings: Finding[] = [];
    for (let i = 0; i < targetCount; i++) {
      const req = pick(requirements, i);
      const type = pick(types, i);
      const tpl = describe[type];
      findings.push({
        id: uid(),
        projectId,
        requirementId: req.id,
        type,
        severity: pick(severities, i),
        category: tpl.category,
        title: tpl.title,
        description: tpl.body(req),
        evidence: req.description ?? req.title,
        createdAt: nowIso(),
        resolved: false,
        ...aiField('demo:radar:scan'),
      });
    }
    return findings;
  }

  async autopsyProject(
    project: Project,
    tasks: Task[],
    requirements: Requirement[],
    blockers: Blocker[],
    captures: Capture[],
  ): Promise<AutopsyDelta> {
    const now = nowIso();
    const timeline: TimelineEvent[] = [];

    const startedAt = project.startedAt ?? project.createdAt ?? now;

    timeline.push({
      id: uid(),
      projectId: project.id,
      kind: 'project:start',
      title: 'Project kickoff',
      description: `${project.name} created with ${tasks.length} planned task${tasks.length === 1 ? '' : 's'}.`,
      occurredAt: startedAt,
      actor: project.ownerId ?? 'owner',
    });

    for (const t of tasks.filter((x) => x.status === 'done').slice(0, 8)) {
      timeline.push({
        id: uid(),
        projectId: project.id,
        kind: 'taskdone',
        title: `Completed: ${t.title}`,
        occurredAt: t.updatedAt ?? t.createdAt,
        refs: { taskId: t.id },
        actor: t.assigneeId ?? t.assignee,
      });
    }

    for (const b of blockers.slice(0, 5)) {
      timeline.push({
        id: uid(),
        projectId: project.id,
        kind: 'blocker',
        title: `Blocker: ${b.title}`,
        description: b.description,
        occurredAt: b.discoveredAt ?? b.createdAt,
        refs: { blockerId: b.id },
      });
    }

    timeline.push({
      id: uid(),
      projectId: project.id,
      kind: 'autopsy',
      title: 'Project autopsy generated',
      description: `Analysed ${tasks.length} tasks, ${requirements.length} requirements, ${captures.length} captures.`,
      occurredAt: now,
      actor: 'workos',
    });

    const blockerPressure = blockers.length / Math.max(1, tasks.length);
    const nLessons = Math.min(5, Math.max(3, 3 + (blockers.length % 3)));
    const lessons: Lesson[] = [];
    for (let i = 0; i < nLessons; i++) {
      const tpl = pick(LESSON_TEMPLATES, i);
      lessons.push({
        id: uid(),
        projectId: project.id,
        title: tpl.title,
        body: tpl.body,
        description: tpl.body,
        category: tpl.category,
        impact: tpl.impact,
        tags: [tpl.category],
        isInsight: false,
        createdAt: now,
        ...aiField('demo:autopsy:lessons'),
      });
    }

    const done = tasks.filter((t) => t.status === 'done').length;
    const blocked = tasks.filter((t) => t.status === 'blocked').length;
    const openBlockers = blockers.filter((b) => !b.resolved).length;
    const velocity = tasks.length ? Math.round((done / tasks.length) * 100) : 0;

    const insights: Insight[] = [
      {
        id: uid(),
        projectId: project.id,
        title: `Completion velocity: ${velocity}%`,
        description: `${done} of ${tasks.length} tasks are done. ${
          velocity >= 70 ? 'Strong throughput — keep the rhythm.' : 'Opportunity to break down blockers.'
        }`,
        body: `${done} of ${tasks.length} tasks are done. ${
          velocity >= 70 ? 'Strong throughput — keep the rhythm.' : 'Opportunity to break down blockers.'
        }`,
        aiScore: velocity,
        type: 'velocity',
        patternTags: ['throughput', 'tasks'],
        impact: velocity >= 70 ? 'low' : 'high',
        createdAt: now,
        ...aiField('demo:autopsy:insights'),
      },
      {
        id: uid(),
        projectId: project.id,
        title: openBlockers === 0 ? 'No open blockers' : `${openBlockers} open blocker${openBlockers === 1 ? '' : 's'}`,
        description: `${blocked} task${blocked === 1 ? '' : 's'} blocked. ${
          openBlockers > 0
            ? 'Assign owners and re-evaluate priorities.'
            : 'Keep it up — surface new blockers quickly.'
        }`,
        body: `${blocked} task${blocked === 1 ? '' : 's'} blocked.`,
        aiScore: openBlockers === 0 ? 95 : Math.max(20, 70 - openBlockers * 15),
        type: 'blocker_health',
        patternTags: ['blockers', 'flow'],
        impact: openBlockers === 0 ? 'low' : 'high',
        createdAt: now,
        ...aiField('demo:autopsy:insights'),
      },
      {
        id: uid(),
        projectId: project.id,
        title: `${requirements.length} requirement${requirements.length === 1 ? '' : 's'} captured`,
        description: `Density: ${(requirements.length / Math.max(1, tasks.length)).toFixed(
          2,
        )} requirements per task. Aim for at least 1 per 3-4 tasks for traceability.`,
        body: `Density: ${(requirements.length / Math.max(1, tasks.length)).toFixed(2)} per task.`,
        aiScore: Math.min(100, 50 + requirements.length * 5),
        type: 'requirements_coverage',
        patternTags: ['requirements', 'coverage'],
        impact: 'medium',
        createdAt: now,
        ...aiField('demo:autopsy:insights'),
      },
      {
        id: uid(),
        projectId: project.id,
        title: 'Blocker density signals planning risk',
        description: `${blockerPressure.toFixed(2)} blockers per task. Above 0.4 usually means dependencies were not mapped up front.`,
        body: `${blockerPressure.toFixed(2)} blockers per task.`,
        aiScore: Math.round(Math.max(0, Math.min(100, 100 - blockerPressure * 100))),
        type: 'dependency_risk',
        patternTags: ['dependencies', 'planning'],
        warningForNextProjects:
          blockerPressure > 0.4
            ? 'Map cross-team dependencies during planning on the next project.'
            : undefined,
        impact: blockerPressure > 0.4 ? 'high' : 'low',
        createdAt: now,
        ...aiField('demo:autopsy:insights'),
      },
    ];

    return { timeline, lessons, insights };
  }

  async parseScreenshot(
    _image: unknown,
    projectId = 'tmp-project',
    captureId?: string,
  ): Promise<ScreenshotCard[]> {
    const count = 3 + Math.floor(Math.random() * 3);
    const cards: ScreenshotCard[] = [];
    for (let i = 0; i < count; i++) {
      cards.push({
        id: uid(),
        projectId,
        captureId,
        title: pick(SCREENSHOT_TITLES, i),
        body: pick(SCREENSHOT_BODIES, i),
        caption: pick(SCREENSHOT_TITLES, i),
        tags: [],
        aiGenerated: true,
        order: i,
        createdAt: nowIso(),
        ...aiField('demo:ocr:screenshot'),
      });
    }
    return cards;
  }
}

/** Short, human-readable label for a requirement. */
function label(r: Requirement): string {
  return (r.title || r.statement || r.description || 'requirement').slice(0, 60);
}
