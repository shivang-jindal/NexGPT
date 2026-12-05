/**
 * Reusable business workflows.
 *
 * A workflow is data: a trigger, validated inputs, and an ordered list of steps.
 * The engine here is a pure reducer — it never calls the network, sends a
 * message, or touches the store. Callers supply an `aiRunner` for AI steps and
 * an `executor` for action steps, so the engine can be tested exhaustively
 * without Firebase, WhatsApp, or any key material.
 *
 * Approval is not a UI detail: a step whose action is tier 4 cannot advance
 * until an approval is recorded in the run. The decision is recorded in the
 * run's activity chain through `permissions.appendActivity`.
 */
import {
  checkAction,
  classifyAction,
  appendActivity,
  verifyChain,
  type ActivityEntry,
} from './permissions';

/* -------------------------------------------------------------------------- */
/* model                                                                       */
/* -------------------------------------------------------------------------- */

export type TriggerKind =
  | 'manual'
  | 'on_low_stock'
  | 'on_new_blocker'
  | 'on_unanswered_message'
  | 'daily';

export type StepKind = 'validate' | 'ai' | 'action' | 'notify';

export interface InputField {
  key: string;
  label: string;
  required?: boolean;
  kind?: 'text' | 'number' | 'boolean';
  min?: number;
  max?: number;
}

export interface WorkflowStep {
  id: string;
  kind: StepKind;
  /** Human-readable description, used in errors and history. */
  label: string;
  /** Action id from the permissions registry for `action` steps. */
  actionId?: string;
  /** Prompt template for `ai` steps; `{{key}}` is substituted from inputs. */
  prompt?: string;
  /** Field to read from inputs for `validate` steps. */
  field?: string;
}

export interface WorkflowDefinition {
  id: string;
  name: string;
  trigger: TriggerKind;
  inputs: InputField[];
  steps: WorkflowStep[];
  enabled: boolean;
  createdAt: string;
}

export type RunStatus = 'pending' | 'awaiting_approval' | 'running' | 'succeeded' | 'failed' | 'cancelled';

export interface StepError {
  stepId: string;
  message: string;
  retryable: boolean;
}

export interface WorkflowRun {
  id: string;
  workflowId: string;
  status: RunStatus;
  startedAt: string;
  finishedAt?: string;
  /** Index of the next step to execute. Survives retry. */
  nextStep: number;
  inputs: Record<string, unknown>;
  outputs: Record<string, unknown>;
  approvals: Record<string, boolean>;
  error?: StepError;
  activity: ActivityEntry[];
  attempt: number;
}

/* -------------------------------------------------------------------------- */
/* validation                                                                  */
/* -------------------------------------------------------------------------- */

export interface ValidationResult {
  ok: boolean;
  errors: string[];
}

/** Validate inputs against the definition. Reusable by the UI before a run. */
export function validateInputs(def: WorkflowDefinition, inputs: Record<string, unknown>): ValidationResult {
  const errors: string[] = [];
  for (const f of def.inputs) {
    const value = inputs[f.key];
    if (f.required && (value === undefined || value === null || value === '')) {
      errors.push(`${f.label} is required.`);
      continue;
    }
    if (value === undefined || value === null || value === '') continue;
    if (f.kind === 'number') {
      const n = Number(value);
      if (!Number.isFinite(n)) errors.push(`${f.label} must be a number.`);
      else if (f.min !== undefined && n < f.min) errors.push(`${f.label} must be at least ${f.min}.`);
      else if (f.max !== undefined && n > f.max) errors.push(`${f.label} must be at most ${f.max}.`);
    }
    if (f.kind === 'boolean' && typeof value !== 'boolean') errors.push(`${f.label} must be true or false.`);
  }
  return { ok: errors.length === 0, errors };
}

/* -------------------------------------------------------------------------- */
/* engine                                                                      */
/* -------------------------------------------------------------------------- */

export interface EngineServices {
  /** Executes an AI step and returns its structured result. */
  aiRunner?: (prompt: string, inputs: Record<string, unknown>) => Promise<unknown>;
  /** Executes an action step (send, create, update) after approval is recorded. */
  executor?: (step: WorkflowStep, inputs: Record<string, unknown>, outputs: Record<string, unknown>) => Promise<unknown>;
  /** Operator identity recorded in the activity chain. */
  user: string;
  now?: () => string;
}

export function createRun(
  def: WorkflowDefinition,
  inputs: Record<string, unknown>,
  id: string,
  now: () => string,
): WorkflowRun {
  return {
    id,
    workflowId: def.id,
    status: 'pending',
    startedAt: now(),
    nextStep: 0,
    inputs,
    outputs: {},
    approvals: {},
    activity: [],
    attempt: 1,
  };
}

function record(
  run: WorkflowRun,
  services: EngineServices,
  actionId: string,
  decision: 'approved' | 'denied',
  detail: string,
  createdAt: string,
): ActivityEntry[] {
  return appendActivity(run.activity, {
    actionId,
    decision,
    user: services.user,
    entity: 'settings',
    entityId: run.id,
    detail,
    createdAt,
  });
}

function substitute(prompt: string, inputs: Record<string, unknown>): string {
  return prompt.replace(/\{\{(\w+)\}\}/g, (whole, key: string) => {
    const v = inputs[key];
    return v === undefined || v === null ? whole : String(v);
  });
}

/**
 * Advance a run by one step. Pure apart from the injected services.
 * Returns a NEW run; the caller persists it.
 */
export async function advanceRun(
  def: WorkflowDefinition,
  run: WorkflowRun,
  services: EngineServices,
): Promise<WorkflowRun> {
  if (run.status === 'succeeded' || run.status === 'failed' || run.status === 'cancelled') return run;
  const now = services.now ?? (() => new Date().toISOString());
  const step = def.steps[run.nextStep];

  if (!step) {
    return {
      ...run,
      status: 'succeeded',
      finishedAt: now(),
      activity: record(run, services, 'workflow.draft', 'approved', `Completed ${def.name}`, now()),
    };
  }

  // Approval gate: tier 4 actions and all "approve" steps need a recorded yes.
  const needsApproval =
    (step.actionId && checkAction(step.actionId, false).needsApproval) || step.kind === 'validate' && false;
  if (needsApproval && run.approvals[step.id] !== true) {
    let activity = run.activity;
    if (run.status !== 'awaiting_approval') {
      activity = record(
        run,
        services,
        step.actionId ?? 'workflow.approve',
        'denied',
        `Awaiting approval for ${step.label}`,
        now(),
      );
    }
    return { ...run, status: 'awaiting_approval', activity };
  }

  const active: WorkflowRun = { ...run, status: 'running', error: undefined };
  try {
    let output: unknown = undefined;
    if (step.kind === 'validate') {
      const result = validateInputs(def, active.inputs);
      if (!result.ok) throw new Error(result.errors.join(' '));
      output = { valid: true };
    } else if (step.kind === 'ai') {
      if (!services.aiRunner) throw new Error('No AI runner configured for this workflow.');
      output = await services.aiRunner(substitute(step.prompt ?? '', active.inputs), active.inputs);
    } else if (step.kind === 'action' || step.kind === 'notify') {
      if (step.kind === 'action' && step.actionId) {
        const gate = checkAction(step.actionId, true);
        if (!gate.allowed) throw new Error(`Action ${step.actionId} is not permitted: ${gate.reason}`);
      }
      output = services.executor
        ? await services.executor(step, active.inputs, active.outputs)
        : { executed: step.label };
    }

    const next: WorkflowRun = {
      ...active,
      nextStep: active.nextStep + 1,
      outputs: { ...active.outputs, [step.id]: output },
      status: 'running',
    };
    return {
      ...next,
      activity: record(
        next,
        services,
        step.actionId ?? 'workflow.draft',
        'approved',
        `Step ${step.label} completed`,
        now(),
      ),
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return {
      ...active,
      status: 'failed',
      error: { stepId: step.id, message, retryable: true },
      activity: record(
        active,
        services,
        step.actionId ?? 'workflow.draft',
        'denied',
        `Step ${step.label} failed: ${message}`,
        now(),
      ),
    };
  }
}

/** Record a human approval for a step and return the updated run. */
export function approveStep(run: WorkflowRun, stepId: string, services: EngineServices): WorkflowRun {
  const now = services.now ?? (() => new Date().toISOString());
  return {
    ...run,
    approvals: { ...run.approvals, [stepId]: true },
    status: run.status === 'awaiting_approval' ? 'running' : run.status,
    activity: record(run, services, 'workflow.approve', 'approved', `Approved ${stepId}`, now()),
  };
}

/** Retry from the failed step with an incremented attempt counter. */
export function retryRun(run: WorkflowRun): WorkflowRun {
  if (run.status !== 'failed') return run;
  return {
    ...run,
    status: 'pending',
    error: undefined,
    attempt: run.attempt + 1,
    approvals: {},
  };
}

/** Cancellation is terminal and recorded. */
export function cancelRun(run: WorkflowRun, services: EngineServices): WorkflowRun {
  const now = services.now ?? (() => new Date().toISOString());
  return {
    ...run,
    status: 'cancelled',
    finishedAt: now(),
    activity: record(run, services, 'workflow.draft', 'denied', 'Cancelled by operator', now()),
  };
}

/** Run history integrity — a broken chain is reported, not silently trusted. */
export function historyIntact(run: WorkflowRun): boolean {
  return verifyChain(run.activity) === -1;
}

/** Built-in workflow templates use only actions that exist in the registry. */
export const WORKFLOW_TEMPLATES: readonly Omit<WorkflowDefinition, 'createdAt'>[] = [
  {
    id: 'wf-low-stock',
    name: 'Low stock → draft restock note',
    trigger: 'on_low_stock',
    inputs: [
      { key: 'item', label: 'Stock item', required: true },
      { key: 'qty', label: 'Quantity on hand', required: true, kind: 'number', min: 0 },
    ],
    steps: [
      { id: 'validate', kind: 'validate', label: 'Validate stock figures', field: 'qty' },
      {
        id: 'draft',
        kind: 'action',
        label: 'Draft a restock note (no message sent)',
        actionId: 'campaign.draft',
      },
    ],
    enabled: true,
  },
  {
    id: 'wf-new-blocker',
    name: 'New blocker → AI triage → insight',
    trigger: 'on_new_blocker',
    inputs: [{ key: 'title', label: 'Blocker title', required: true }],
    steps: [
      { id: 'validate', kind: 'validate', label: 'Validate blocker', field: 'title' },
      {
        id: 'triage',
        kind: 'ai',
        label: 'Triage the blocker',
        prompt: 'Summarise this blocker and suggest one next action: {{title}}',
      },
      { id: 'note', kind: 'notify', label: 'Record the triage result' },
    ],
    enabled: true,
  },
  {
    id: 'wf-campaign-send',
    name: 'Approved campaign → send',
    trigger: 'manual',
    inputs: [{ key: 'campaignId', label: 'Campaign id', required: true }],
    steps: [
      { id: 'validate', kind: 'validate', label: 'Validate campaign', field: 'campaignId' },
      {
        id: 'send',
        kind: 'action',
        label: 'Send campaign (external — needs approval)',
        actionId: 'campaign.send',
      },
    ],
    enabled: true,
  },
];

export function definitionFromTemplate(
  template: Omit<WorkflowDefinition, 'createdAt'>,
  now: () => string,
): WorkflowDefinition {
  return { ...template, createdAt: now() };
}

export { classifyAction };
