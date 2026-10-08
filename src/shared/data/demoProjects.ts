import type {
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
  UIState,
  UserSettings,
} from '../types';
// Type-only import: erased at compile time, so the store <-> seed cycle is safe.
import type { WorkOSState } from '../store/useWorkOSStore';
import { addDays, subDays } from 'date-fns';

/**
 * Demo dataset backing `resetDemo()`.
 *
 * Everything here conforms to the canonical schema in `shared/types/domain.ts`
 * and is written so the app has something meaningful to show on first run.
 */

/** Midnight-anchored ISO timestamp, `offset` days from today. */
function days(offset: number, hour = 12): string {
  const d = offset >= 0 ? addDays(new Date(), offset) : subDays(new Date(), -offset);
  d.setHours(hour, 0, 0, 0);
  return d.toISOString();
}

const settings: UserSettings = {
  theme: 'system',
  showOnboarding: true,
  aiEnabled: true,
  radarAutoRun: false,
  saveToDisk: false,
  confirmDestructive: true,
  telemetry: false,
  aiProvider: 'demo',
};

const ui: UIState = {
  sidebarOpen: true,
  searchOpen: false,
  captureOpen: false,
  onboardingShown: true,
};

/* ------------------------------------------------------------------ */
/* Projects                                                            */
/* ------------------------------------------------------------------ */

const projects: Project[] = [
  {
    id: 'website-redesign',
    name: 'Marketing Website Redesign',
    description: 'Rebuild the public marketing site on a new brand system with CMS integration.',
    status: 'active',
    createdAt: days(-30),
    deadlineAt: days(12),
    deadline: days(12),
    startedAt: days(-30),
    tags: ['design', 'web', 'priority'],
    ownerId: 'u1',
  },
  {
    id: 'inventory-sync',
    name: 'Wholesale Inventory Sync',
    description: 'Replace the shared spreadsheet with a tracked inventory pipeline for the textile catalogue.',
    status: 'active',
    createdAt: days(-18),
    deadlineAt: days(5),
    deadline: days(5),
    startedAt: days(-18),
    tags: ['inventory', 'ops'],
    ownerId: 'u1',
  },
  {
    id: 'science-fair',
    name: '8th Grade Science Fair',
    description: 'Plant-growth experiment with data logging and a display board.',
    status: 'planning',
    createdAt: days(-6),
    tags: ['personal'],
  },
  {
    id: 'payments-v2',
    name: 'Payments v2 Migration',
    description: 'Move off the legacy gateway and reconcile historical invoices.',
    status: 'done',
    createdAt: days(-90),
    deadlineAt: days(-14),
    deadline: days(-14),
    startedAt: days(-90),
    endedAt: days(-14),
    tags: ['billing', 'tech-debt'],
    avgBlockerResolveHours: 26,
  },
];

const currentProjectId = 'website-redesign';

/* ------------------------------------------------------------------ */
/* Tasks                                                               */
/* ------------------------------------------------------------------ */

let taskSeq = 0;
function task(projectId: string, title: string, over: Partial<Task> = {}): Task {
  taskSeq += 1;
  const createdAt = over.createdAt ?? days(-20);
  return {
    id: `task-${taskSeq}`,
    projectId,
    title,
    status: 'todo',
    priority: 'medium',
    createdAt,
    updatedAt: createdAt,
    aiStatus: 'CONFIRMED',
    aiSource: 'seed',
    aiConfidence: 1,
    ...over,
  };
}

const tasks: Task[] = [
  task('website-redesign', 'Finalise brand colour tokens', {
    status: 'done',
    priority: 'high',
    createdAt: days(-28),
    updatedAt: days(-21),
    assigneeId: 'u1',
  }),
  task('website-redesign', 'Build homepage hero section', {
    status: 'in_progress',
    priority: 'high',
    dueAt: days(2),
    createdAt: days(-20),
    updatedAt: days(-1),
    assigneeId: 'u1',
  }),
  task('website-redesign', 'Migrate blog templates to the CMS', {
    status: 'blocked',
    priority: 'urgent',
    dueAt: days(4),
    createdAt: days(-18),
    updatedAt: days(-3),
    dependsOn: ['task-2'],
  }),
  task('website-redesign', 'Rewrite product page copy', {
    status: 'todo',
    priority: 'medium',
    dueAt: days(9),
    createdAt: days(-15),
    updatedAt: days(-15),
  }),
  task('website-redesign', 'Accessibility audit against WCAG AA', {
    status: 'review',
    priority: 'high',
    dueAt: days(11),
    createdAt: days(-12),
    updatedAt: days(-2),
  }),
  task('website-redesign', 'Set up 301 redirect map', {
    status: 'done',
    priority: 'low',
    createdAt: days(-24),
    updatedAt: days(-16),
  }),

  task('inventory-sync', 'Model stock items, sets and BOM components', {
    status: 'done',
    priority: 'urgent',
    createdAt: days(-17),
    updatedAt: days(-13),
    assigneeId: 'u1',
  }),
  task('inventory-sync', 'Append-only audit log for every stock change', {
    status: 'done',
    priority: 'high',
    createdAt: days(-16),
    updatedAt: days(-10),
  }),
  task('inventory-sync', 'Low-stock alerting by category', {
    status: 'in_progress',
    priority: 'high',
    dueAt: days(3),
    createdAt: days(-11),
    updatedAt: days(-1),
  }),
  task('inventory-sync', 'Import historical stock sheet', {
    status: 'todo',
    priority: 'medium',
    dueAt: days(6),
    createdAt: days(-9),
    updatedAt: days(-9),
  }),
  task('inventory-sync', 'Reconcile physical count with system', {
    status: 'blocked',
    priority: 'urgent',
    dueAt: days(1),
    createdAt: days(-8),
    updatedAt: days(-2),
  }),

  task('science-fair', 'Select the plant species', {
    status: 'done',
    priority: 'medium',
    createdAt: days(-6),
    updatedAt: days(-5),
  }),
  task('science-fair', 'Build the daily-height data logger', {
    status: 'in_progress',
    priority: 'high',
    dueAt: days(7),
    createdAt: days(-4),
    updatedAt: days(-1),
  }),
  task('science-fair', 'Prepare the display board', {
    status: 'todo',
    priority: 'low',
    dueAt: days(20),
    createdAt: days(-3),
    updatedAt: days(-3),
  }),

  task('payments-v2', 'Export legacy invoice history', {
    status: 'done',
    priority: 'high',
    createdAt: days(-80),
    updatedAt: days(-70),
  }),
  task('payments-v2', 'Dual-write during cutover window', {
    status: 'done',
    priority: 'critical',
    createdAt: days(-60),
    updatedAt: days(-40),
  }),
  task('payments-v2', 'Reconcile cutover week discrepancies', {
    status: 'done',
    priority: 'critical',
    createdAt: days(-40),
    updatedAt: days(-16),
  }),
  task('payments-v2', 'Retire the legacy gateway credentials', {
    status: 'done',
    priority: 'medium',
    createdAt: days(-30),
    updatedAt: days(-14),
  }),
];

/* ------------------------------------------------------------------ */
/* Requirements                                                        */
/* ------------------------------------------------------------------ */

let reqSeq = 0;
function requirement(projectId: string, title: string, over: Partial<Requirement> = {}): Requirement {
  reqSeq += 1;
  const createdAt = over.createdAt ?? days(-19);
  return {
    id: `req-${reqSeq}`,
    projectId,
    title,
    description: title,
    statement: `System shall ${title.charAt(0).toLowerCase()}${title.slice(1)}`,
    type: 'functional',
    category: 'functional',
    criticality: 'should',
    priority: 'medium',
    status: 'new',
    source: 'seed',
    createdAt,
    updatedAt: createdAt,
    aiStatus: 'INFERRED',
    aiSource: 'seed',
    aiConfidence: 0.7,
    ...over,
  };
}

const requirements: Requirement[] = [
  requirement('website-redesign', 'Pages must load in under 2.5s on 4G', {
    type: 'performance',
    category: 'performance',
    criticality: 'must',
    priority: 'high',
    status: 'accepted',
    storyPoints: 5,
  }),
  requirement('website-redesign', 'Every interactive element must be keyboard reachable', {
    type: 'security',
    category: 'usability',
    criticality: 'must',
    priority: 'high',
    status: 'accepted',
  }),
  requirement('website-redesign', 'Blog content must be editable without a deploy', {
    criticality: 'must',
    priority: 'high',
  }),
  requirement('website-redesign', 'Legacy URLs must 301 to their new location', {
    type: 'technical',
    category: 'technical',
    priority: 'medium',
    status: 'investigating',
  }),
  requirement('website-redesign', 'Contact form must be spam-resistant', {
    type: 'security',
    category: 'security',
    criticality: 'should',
    priority: 'medium',
  }),

  requirement('inventory-sync', 'Every stock change must be attributable', {
    type: 'non-functional',
    category: 'compliance',
    criticality: 'must',
    priority: 'urgent',
    status: 'accepted',
  }),
  requirement('inventory-sync', 'Stock quantities must never silently go negative', {
    type: 'functional',
    category: 'business',
    criticality: 'must',
    priority: 'high',
  }),
  requirement('inventory-sync', 'Composite sets must support bill-of-materials deduction', {
    criticality: 'should',
    priority: 'high',
    status: 'accepted',
  }),
  requirement('inventory-sync', 'Low-stock alerts must respect per-item thresholds', {
    category: 'business',
    priority: 'medium',
  }),

  requirement('science-fair', 'Measurements must be recorded at least once per day', {
    category: 'functional',
    criticality: 'must',
    priority: 'medium',
    status: 'accepted',
  }),
  requirement('science-fair', 'Only one variable may change across the trial', {
    category: 'business',
    criticality: 'must',
    priority: 'high',
  }),

  requirement('payments-v2', 'No invoice may be lost during cutover', {
    type: 'business',
    category: 'compliance',
    criticality: 'must',
    priority: 'urgent',
    status: 'done',
  }),
  requirement('payments-v2', 'Historical invoices must remain downloadable', {
    priority: 'medium',
    status: 'done',
  }),
];

/* ------------------------------------------------------------------ */
/* Blockers, deadlines, dependencies                                   */
/* ------------------------------------------------------------------ */

let blockerSeq = 0;
function blocker(projectId: string, title: string, over: Partial<Blocker> = {}): Blocker {
  blockerSeq += 1;
  const createdAt = over.createdAt ?? days(-14);
  return {
    id: `blk-${blockerSeq}`,
    projectId,
    title,
    description: title,
    severity: 'medium',
    resolved: false,
    status: 'open',
    discoveredAt: createdAt,
    createdAt,
    aiStatus: 'INFERRED',
    aiSource: 'seed',
    aiConfidence: 0.75,
    ...over,
  };
}

const blockers: Blocker[] = [
  blocker('website-redesign', 'CMS template migration blocked on schema mismatch', {
    severity: 'critical',
    taskId: 'task-3',
    raisedBy: 'u1',
    createdAt: days(-16),
    discoveredAt: days(-16),
  }),
  blocker('website-redesign', 'Brand fonts not yet licensed for web use', {
    severity: 'high',
    taskId: 'task-1',
    createdAt: days(-13),
    discoveredAt: days(-13),
  }),
  blocker('website-redesign', 'Legal review of the privacy copy', {
    severity: 'medium',
    taskId: 'task-5',
    resolved: true,
    status: 'resolved',
    resolvedAt: days(-5),
    createdAt: days(-10),
    discoveredAt: days(-10),
  }),
  blocker('inventory-sync', 'Physical count disagrees with system by 14 units', {
    severity: 'critical',
    taskId: 'task-11',
    raisedBy: 'ops',
    createdAt: days(-8),
    discoveredAt: days(-8),
  }),
  blocker('inventory-sync', 'Supplier feed still arrives as a spreadsheet', {
    severity: 'high',
    createdAt: days(-7),
    discoveredAt: days(-7),
  }),
  blocker('inventory-sync', 'Barcode scanner firmware drift', {
    severity: 'low',
    resolved: true,
    status: 'resolved',
    resolvedAt: days(-2),
    createdAt: days(-6),
    discoveredAt: days(-6),
  }),
  blocker('science-fair', 'Grow lights on back-order until next month', {
    severity: 'medium',
    taskId: 'task-14',
    createdAt: days(-4),
    discoveredAt: days(-4),
  }),
  blocker('payments-v2', 'Legacy gateway rate-limited the export', {
    severity: 'high',
    resolved: true,
    status: 'resolved',
    resolvedAt: days(-70),
    createdAt: days(-80),
    discoveredAt: days(-80),
  }),
  blocker('payments-v2', 'Two invoices needed manual reconciliation', {
    severity: 'critical',
    resolved: true,
    status: 'resolved',
    resolvedAt: days(-18),
    createdAt: days(-40),
    discoveredAt: days(-40),
  }),
];

let deadlineSeq = 0;
function deadline(projectId: string, title: string, dueAt: string, status: Deadline['status'], taskId?: string): Deadline {
  deadlineSeq += 1;
  return { id: `dl-${deadlineSeq}`, projectId, taskId, title, dueAt, status };
}

const deadlines: Deadline[] = [
  deadline('website-redesign', 'Hero section ready for review', days(2), 'due-soon', 'task-2'),
  deadline('website-redesign', 'CMS migration cutover', days(4), 'at_risk', 'task-3'),
  deadline('website-redesign', 'Copy sign-off from brand team', days(9), 'on_track', 'task-4'),
  deadline('website-redesign', 'WCAG AA audit complete', days(11), 'upcoming', 'task-5'),
  deadline('inventory-sync', 'Low-stock alerts in production', days(3), 'due-soon', 'task-9'),
  deadline('inventory-sync', 'Historical sheet imported', days(6), 'on_track', 'task-10'),
  deadline('inventory-sync', 'Physical reconciliation signed off', days(1), 'missed', 'task-11'),
  deadline('science-fair', 'Data logger running', days(7), 'on_track', 'task-14'),
  deadline('science-fair', 'Display board assembled', days(20), 'upcoming', 'task-15'),
];

let depSeq = 0;
const dependencies: Dependency[] = [
  { id: `dep-${++depSeq}`, projectId: 'website-redesign', fromTaskId: 'task-2', toTaskId: 'task-3', type: 'blocks', reason: 'Migration consumes the hero layout' },
  { id: `dep-${++depSeq}`, projectId: 'website-redesign', fromTaskId: 'task-4', toTaskId: 'task-5', type: 'depends-on', reason: 'Audit needs final copy' },
  { id: `dep-${++depSeq}`, projectId: 'inventory-sync', fromTaskId: 'task-7', toTaskId: 'task-8', type: 'blocks', reason: 'Audit log must exist before alerting' },
  { id: `dep-${++depSeq}`, projectId: 'inventory-sync', fromTaskId: 'task-9', toTaskId: 'task-11', type: 'related', reason: 'Alerts surface the count discrepancy' },
  { id: `dep-${++depSeq}`, projectId: 'science-fair', fromTaskId: 'task-13', toTaskId: 'task-14', type: 'blocks' },
];

/* ------------------------------------------------------------------ */
/* Captures                                                            */
/* ------------------------------------------------------------------ */

const captures: Capture[] = [
  {
    id: 'cap-1',
    projectId: 'website-redesign',
    type: 'note',
    title: 'Kickoff call — redesign scope',
    content: 'Agreed to defer the pricing page to phase two.',
    sourceText:
      'Kickoff call notes\n- Finalise brand colour tokens by Friday\n- Must: every interactive element keyboard reachable\n- Blocked by CMS template schema mismatch',
    images: [],
    tasks: [],
    requirements: [],
    deadlines: [],
    blockers: [],
    createdAt: days(-29),
    summary: 'Parsed 3 lines: 2 tasks, 1 requirement, 1 blocker.',
    aiStatus: 'CONFIRMED',
    aiSource: 'demo:extract:text',
    aiConfidence: 0.94,
  },
  {
    id: 'cap-2',
    projectId: 'website-redesign',
    type: 'screenshot',
    title: 'Competitor homepage — hero pattern',
    content: 'Reference for the hero layout.',
    sourceText: 'Hero uses a two-column split with the product shot bleeding to the right edge.',
    images: [],
    tasks: [],
    requirements: [],
    deadlines: [],
    blockers: [],
    createdAt: days(-11),
    aiStatus: 'INFERRED',
    aiSource: 'demo:ocr:screenshot',
    aiConfidence: 0.66,
  },
  {
    id: 'cap-3',
    projectId: 'inventory-sync',
    type: 'note',
    title: 'Warehouse walk-through notes',
    content: 'Rack A and Rack B disagree with the sheet.',
    sourceText:
      'Warehouse walk-through\n- Reconcile physical count with system\n- Low-stock alerting by category\n- Blocked: supplier feed still a spreadsheet',
    images: [],
    tasks: [],
    requirements: [],
    deadlines: [],
    blockers: [],
    createdAt: days(-8),
    aiStatus: 'CONFIRMED',
    aiSource: 'demo:extract:text',
    aiConfidence: 0.91,
  },
  {
    id: 'cap-4',
    projectId: '',
    type: 'note',
    title: 'Inbox — pricing question from a buyer',
    content: 'Unfiled. Needs routing to a project.',
    sourceText: 'Buyer asked for wholesale rates on cotton saree sets.',
    images: [],
    tasks: [],
    requirements: [],
    deadlines: [],
    blockers: [],
    createdAt: days(-2),
    aiStatus: 'INFERRED',
    aiSource: 'user-capture',
    aiConfidence: 1,
  },
];

/* ------------------------------------------------------------------ */
/* Findings (Radar)                                                    */
/* ------------------------------------------------------------------ */

let findingSeq = 0;
function finding(projectId: string, over: Partial<Finding> & Pick<Finding, 'title' | 'requirementId'>): Finding {
  findingSeq += 1;
  return {
    id: `find-${findingSeq}`,
    projectId,
    description: over.title,
    severity: 'medium',
    type: 'gap',
    category: 'scope-gap',
    resolved: false,
    createdAt: days(-5),
    aiStatus: 'INFERRED',
    aiSource: 'demo:radar:scan',
    aiConfidence: 0.7,
    ...over,
  };
}

const findings: Finding[] = [
  finding('website-redesign', {
    title: 'Coverage gap around redirect behaviour',
    requirementId: 'req-4',
    type: 'gap',
    severity: 'high',
    description:
      '"Legacy URLs must 301 to their new location" does not specify what happens to unmatched or chained redirects.',
  }),
  finding('website-redesign', {
    title: 'Ambiguous wording needs a test of success',
    requirementId: 'req-1',
    type: 'ambiguity',
    severity: 'medium',
    description: '"Pages must load in under 2.5s on 4G" does not state which percentile or which pages.',
  }),
  finding('website-redesign', {
    title: 'Delivery risk from unstated dependency',
    requirementId: 'req-3',
    type: 'risk',
    severity: 'critical',
    description: 'CMS editing implies an integration not listed in scope. Confirm vendor and owner.',
  }),
  finding('inventory-sync', {
    title: 'Possible conflict with adjacent requirements',
    requirementId: 'req-8',
    type: 'conflict',
    severity: 'high',
    description: 'Criticality "must" on negative stock may contradict the existing spreadsheet workflow.',
  }),
  finding('inventory-sync', {
    title: 'Missing supporting requirement',
    requirementId: 'req-7',
    type: 'missing',
    severity: 'medium',
    description: 'Nothing specifies who is permitted to void an audit-log entry.',
  }),
  finding('science-fair', {
    title: 'Coverage gap around the control group',
    requirementId: 'req-12',
    type: 'gap',
    severity: 'low',
    description: '"Only one variable may change" implies a control, which no requirement establishes.',
    resolved: true,
    resolvedNote: 'Added a second grow-light unit as the control on day 2.',
    resolvedAt: days(-3),
  }),
];

/* ------------------------------------------------------------------ */
/* Screenshots (SnapFlow)                                              */
/* ------------------------------------------------------------------ */

const screenshots: ScreenshotCard[] = [
  {
    id: 'shot-1',
    projectId: 'website-redesign',
    title: 'Homepage hero',
    body: 'Two-column split: headline and CTA left, product image bleeding to the right viewport edge.',
    caption: 'Hero layout reference',
    tags: ['layout', 'hero'],
    aiGenerated: true,
    order: 0,
    createdAt: days(-11),
    aiStatus: 'INFERRED',
    aiSource: 'demo:ocr:screenshot',
    aiConfidence: 0.72,
  },
  {
    id: 'shot-2',
    projectId: 'website-redesign',
    title: 'Pricing table',
    body: 'Three-tier comparison with a highlighted middle column and a per-seat footnote.',
    caption: 'Pricing table pattern',
    tags: ['pricing'],
    aiGenerated: true,
    order: 1,
    createdAt: days(-11),
    aiStatus: 'INFERRED',
    aiSource: 'demo:ocr:screenshot',
    aiConfidence: 0.68,
  },
  {
    id: 'shot-3',
    projectId: 'website-redesign',
    title: 'Footer link groups',
    body: 'Four link columns plus a locale selector and a legal strip.',
    caption: 'Footer structure',
    tags: ['navigation'],
    aiGenerated: true,
    order: 2,
    createdAt: days(-10),
    aiStatus: 'INFERRED',
    aiSource: 'demo:ocr:screenshot',
    aiConfidence: 0.81,
  },
];

/* ------------------------------------------------------------------ */
/* Decisions                                                           */
/* ------------------------------------------------------------------ */

const decisions: Decision[] = [
  {
    id: 'dec-1',
    projectId: 'website-redesign',
    title: 'Defer the pricing page to phase two',
    rationale: 'Phase one is already carrying the CMS migration; adding pricing would push the cutover past the deadline.',
    alternatives: ['Ship pricing in phase one', 'Replace the blog work with pricing'],
    outcome: 'Phase one scope frozen at nine tasks.',
    context: 'Kickoff call',
    decidedById: 'u1',
    decidedBy: 'u1',
    decidedAt: days(-28),
    aiStatus: 'CONFIRMED',
    aiSource: 'user',
    aiConfidence: 1,
  },
  {
    id: 'dec-2',
    projectId: 'website-redesign',
    title: 'Use a token-based colour system over raw hex values',
    rationale: 'Dark mode and the brand refresh both need semantic tokens; raw hex cannot be re-themed.',
    alternatives: ['Keep raw hex and re-theme with a build step'],
    outcome: 'Tokens defined in task-1 and consumed everywhere else.',
    decidedById: 'u1',
    decidedBy: 'u1',
    decidedAt: days(-21),
    aiStatus: 'CONFIRMED',
    aiSource: 'user',
    aiConfidence: 1,
  },
  {
    id: 'dec-3',
    projectId: 'inventory-sync',
    title: 'Keep the audit log append-only',
    rationale: 'Attribution is a hard requirement; allowing edits would undermine it.',
    alternatives: ['Allow edits with a reason field'],
    outcome: 'Corrections are recorded as new compensating entries.',
    decidedById: 'u1',
    decidedBy: 'u1',
    decidedAt: days(-17),
    aiStatus: 'CONFIRMED',
    aiSource: 'user',
    aiConfidence: 1,
  },
  {
    id: 'dec-4',
    projectId: 'payments-v2',
    title: 'Dual-write for one week rather than a hard cutover',
    rationale: 'A one-week overlap made the two manual reconciliations recoverable instead of lost.',
    alternatives: ['Hard cutover during a maintenance window'],
    outcome: 'Cutover completed with zero lost invoices.',
    decidedById: 'u1',
    decidedBy: 'u1',
    decidedAt: days(-60),
    aiStatus: 'CONFIRMED',
    aiSource: 'user',
    aiConfidence: 1,
  },
];

/* ------------------------------------------------------------------ */
/* Lessons & insights (Autopsy)                                        */
/* ------------------------------------------------------------------ */

const lessons: Lesson[] = [
  {
    id: 'les-1',
    projectId: 'payments-v2',
    title: 'Overlap beats a hard cutover',
    body: 'Dual-writing for a week turned a high-stakes migration into a routine one. The two manual reconciliations were a tax worth paying.',
    description: 'Dual-writing for a week turned a high-stakes migration into a routine one.',
    category: 'process',
    impact: 'high',
    tags: ['migration', 'risk'],
    isInsight: false,
    createdAt: days(-45),
    aiStatus: 'CONFIRMED',
    aiSource: 'demo:autopsy:lessons',
    aiConfidence: 0.9,
  },
  {
    id: 'les-2',
    projectId: 'payments-v2',
    title: 'Write the rollback plan before the migration window',
    body: 'Having a rehearsed rollback removed the decision pressure during cutover week entirely.',
    description: 'A rehearsed rollback removed decision pressure during cutover.',
    category: 'planning',
    impact: 'high',
    tags: ['migration'],
    isInsight: false,
    createdAt: days(-44),
    aiStatus: 'CONFIRMED',
    aiSource: 'demo:autopsy:lessons',
    aiConfidence: 0.88,
  },
  {
    id: 'les-3',
    projectId: 'website-redesign',
    title: 'Unowned blockers stay open far too long',
    body: 'Two blockers sat for over a week because no one was accountable. Assigning an owner at detection time is the whole fix.',
    description: 'Two blockers sat for over a week with no accountable owner.',
    category: 'communication',
    impact: 'high',
    tags: ['blockers'],
    isInsight: false,
    createdAt: days(-9),
    aiStatus: 'INFERRED',
    aiSource: 'demo:autopsy:lessons',
    aiConfidence: 0.74,
  },
  {
    id: 'les-4',
    projectId: 'inventory-sync',
    title: 'Reconcile against physical stock before building features',
    body: 'The count discrepancy was found while building alerting. Doing it first would have made every later number trustworthy.',
    description: 'The count discrepancy was found too late.',
    category: 'review',
    impact: 'medium',
    tags: ['inventory'],
    isInsight: false,
    createdAt: days(-6),
    aiStatus: 'INFERRED',
    aiSource: 'demo:autopsy:lessons',
    aiConfidence: 0.69,
  },
];

const insights: Insight[] = [
  {
    id: 'ins-1',
    projectId: 'website-redesign',
    title: 'Dependencies were mapped too late',
    body: 'Blockers cluster around cross-team dependencies that were never assigned an owner during planning.',
    description: 'Blockers cluster around cross-team dependencies with no owner.',
    aiScore: 78,
    type: 'dependency_risk',
    patternTags: ['dependencies', 'planning'],
    warningForNextProjects: 'Assign a named owner to every cross-team dependency before sprint start.',
    impact: 'high',
    createdAt: days(-7),
    aiStatus: 'INFERRED',
    aiSource: 'demo:autopsy:insights',
    aiConfidence: 0.76,
  },
  {
    id: 'ins-2',
    projectId: 'payments-v2',
    title: 'Projects with a rehearsed rollback shipped faster',
    body: 'Migration projects that wrote and rehearsed a rollback plan reported materially shorter cutover weeks.',
    description: 'Rehearsed rollbacks correlated with shorter cutover weeks.',
    aiScore: 91,
    type: 'delivery',
    patternTags: ['migration', 'risk'],
    impact: 'high',
    createdAt: days(-40),
    aiStatus: 'CONFIRMED',
    aiSource: 'demo:autopsy:insights',
    aiConfidence: 0.9,
  },
  {
    id: 'ins-3',
    projectId: 'inventory-sync',
    title: 'Requirements density is below the traceability threshold',
    body: 'At 0.4 requirements per task, several tasks have no stated requirement to trace back to.',
    description: 'Several tasks have no requirement to trace back to.',
    aiScore: 54,
    type: 'requirements_coverage',
    patternTags: ['requirements', 'coverage'],
    impact: 'medium',
    createdAt: days(-5),
    aiStatus: 'INFERRED',
    aiSource: 'demo:autopsy:insights',
    aiConfidence: 0.64,
  },
];

/* ------------------------------------------------------------------ */
/* Timeline                                                            */
/* ------------------------------------------------------------------ */

let tlSeq = 0;
function event(projectId: string, kind: TimelineEvent['kind'], title: string, occurredAt: string, extra: Partial<TimelineEvent> = {}): TimelineEvent {
  tlSeq += 1;
  return { id: `tl-${tlSeq}`, projectId, kind, title, occurredAt, ...extra };
}

const timelineEvents: TimelineEvent[] = [
  event('website-redesign', 'project:start', 'Project kickoff', days(-30), { actor: 'u1', description: 'Redesign approved with a 6-week window.' }),
  event('website-redesign', 'decision', 'Decision: defer pricing to phase two', days(-28), { actor: 'u1' }),
  event('website-redesign', 'taskdone', 'Completed: Set up 301 redirect map', days(-16), { refs: { taskId: 'task-6' } }),
  event('website-redesign', 'taskdone', 'Completed: Finalise brand colour tokens', days(-21), { refs: { taskId: 'task-1' } }),
  event('website-redesign', 'blocker', 'Blocker: CMS template migration blocked on schema mismatch', days(-16), { description: 'Waiting on the CMS vendor to expose the legacy field map.' }),
  event('website-redesign', 'snapshot', 'Mid-project context snapshot', days(-12)),
  event('website-redesign', 'capture', 'Captured "Competitor homepage — hero pattern"', days(-11)),
  event('website-redesign', 'task', 'Task added: Accessibility audit against WCAG AA', days(-12)),
  event('inventory-sync', 'project:start', 'Project kickoff', days(-18), { actor: 'u1' }),
  event('inventory-sync', 'taskdone', 'Completed: Model stock items, sets and BOM components', days(-13), { refs: { taskId: 'task-7' } }),
  event('inventory-sync', 'taskdone', 'Completed: Append-only audit log for every stock change', days(-10), { refs: { taskId: 'task-8' } }),
  event('inventory-sync', 'decision', 'Decision: keep the audit log append-only', days(-17), { actor: 'u1' }),
  event('inventory-sync', 'blocker', 'Blocker: Physical count disagrees with system by 14 units', days(-8)),
  event('inventory-sync', 'deadline', 'Deadline missed: physical reconciliation sign-off', days(-1), { description: 'Blocked on the supplier feed.' }),
  event('payments-v2', 'project:start', 'Project kickoff', days(-90)),
  event('payments-v2', 'decision', 'Decision: dual-write for one week', days(-60), { actor: 'u1' }),
  event('payments-v2', 'taskdone', 'Completed: Reconcile cutover week discrepancies', days(-16)),
  event('payments-v2', 'deadline', 'Project shipped', days(-14)),
  event('science-fair', 'project:start', 'Project kickoff', days(-6)),
  event('science-fair', 'taskdone', 'Completed: Select the plant species', days(-5)),
];

/* ------------------------------------------------------------------ */
/* Snapshots & notes                                                   */
/* ------------------------------------------------------------------ */

const snapshots: ContextSnapshot[] = [
  {
    id: 'snap-1',
    projectId: 'website-redesign',
    title: 'Pre-CMS-migration checkpoint',
    description: 'State right before the template migration started.',
    capturedAt: days(-12),
    createdAt: days(-12),
    aiStatus: 'CONFIRMED',
    aiSource: 'user-snapshot',
    aiConfidence: 1,
    payload: {
      tasks: tasks.filter((t) => t.projectId === 'website-redesign').slice(0, 4),
      requirements: requirements.filter((r) => r.projectId === 'website-redesign'),
      captures: captures.filter((c) => c.projectId === 'website-redesign'),
      blockers: blockers.filter((b) => b.projectId === 'website-redesign'),
      decisions: decisions.filter((d) => d.projectId === 'website-redesign'),
    },
  },
  {
    id: 'snap-2',
    projectId: 'inventory-sync',
    title: 'Before the physical reconciliation',
    description: 'Good place to roll back to if the import goes wrong.',
    capturedAt: days(-7),
    createdAt: days(-7),
    aiStatus: 'CONFIRMED',
    aiSource: 'user-snapshot',
    aiConfidence: 1,
    payload: {
      tasks: tasks.filter((t) => t.projectId === 'inventory-sync'),
      requirements: requirements.filter((r) => r.projectId === 'inventory-sync'),
      captures: captures.filter((c) => c.projectId === 'inventory-sync'),
      blockers: blockers.filter((b) => b.projectId === 'inventory-sync'),
      decisions: decisions.filter((d) => d.projectId === 'inventory-sync'),
    },
  },
];

const notes: Note[] = [
  {
    id: 'note-1',
    projectId: 'website-redesign',
    title: 'Brand voice',
    content: 'Plain, concrete, no exclamation marks. Lead with the constraint, not the benefit.',
    tags: ['copy'],
    createdAt: days(-27),
    updatedAt: days(-27),
  },
  {
    id: 'note-2',
    projectId: 'inventory-sync',
    title: 'Counting convention',
    content: 'Sets are counted as one unit. Fabric is counted in meters, not rolls, for reconciliation.',
    tags: ['inventory', 'process'],
    createdAt: days(-15),
    updatedAt: days(-4),
  },
];

/* ------------------------------------------------------------------ */
/* Public seed                                                         */
/* ------------------------------------------------------------------ */

/**
 * Returns the complete demo state for {@link useWorkOSStore.resetDemo}.
 *
 * `toasts` is deliberately empty so resetting never replays stale messages.
 */
export function seedAll(): WorkOSState {
  return {
    projects,
    currentProjectId,
    captures,
    tasks,
    requirements,
    findings,
    screenshots,
    blockers,
    decisions,
    snapshots,
    lessons,
    insights,
    timelineEvents,
    deadlines,
    dependencies,
    notes,
    autopsies: [],
    settings,
    toasts: [],
    ui,
  };
}

export const seed = {
  projects,
  tasks,
  requirements,
  blockers,
  deadlines,
  dependencies,
  captures,
  findings,
  screenshots,
  decisions,
  lessons,
  insights,
  timelineEvents,
  snapshots,
  notes,
};
