/**
 * Workflow builder + run console.
 *
 * Steps advance one at a time under operator control. This is deliberate:
 * an AI-proposed or consequential step cannot run unattended just because a
 * button was clicked. Approval is a recorded decision in the run's activity
 * chain, not a transient `window.confirm`.
 *
 * The executor is intentionally conservative. It can create local drafts and
 * record notes. It refuses to send WhatsApp messages — that belongs to the
 * official Business Platform adapter (Phase 4), not to a workflow shell.
 */
import * as React from 'react';
import { Badge, Button, Input, Select } from '@/shared/components/ui';
import { useWorkOSWholesalerStore } from '@/store/workosStore';
import { getStorageScope } from '@/shared/store/storageScope';
import {
  WORKFLOW_TEMPLATES,
  validateInputs,
  createRun,
  advanceRun,
  approveStep,
  retryRun,
  cancelRun,
  historyIntact,
  type WorkflowDefinition,
  type WorkflowRun,
  type EngineServices,
} from './workflows';
import { classifyAction } from './permissions';

const KEY = 'nexgpt-workflows';

function storageKey(): string {
  const uid = getStorageScope();
  return uid ? `${KEY}:u_${uid}` : KEY;
}

function loadRuns(): Record<string, WorkflowRun[]> {
  try {
    return JSON.parse(localStorage.getItem(storageKey()) || '{}') as Record<string, WorkflowRun[]>;
  } catch {
    return {};
  }
}

const now = () => new Date().toISOString();

export const WorkflowsPanel: React.FC = () => {
  const addCampaign = useWorkOSWholesalerStore((s) => s.addCampaign);
  const [definitions, setDefinitions] = React.useState<WorkflowDefinition[]>(() =>
    WORKFLOW_TEMPLATES.map((t) => ({ ...t, createdAt: now() })),
  );
  const [runs, setRuns] = React.useState<Record<string, WorkflowRun[]>>(loadRuns);
  const [selected, setSelected] = React.useState('');
  const [inputs, setInputs] = React.useState<Record<string, unknown>>({});
  const [busy, setBusy] = React.useState(false);
  const [message, setMessage] = React.useState('');

  React.useEffect(() => {
    try {
      localStorage.setItem(storageKey(), JSON.stringify(runs));
    } catch {
      /* storage unavailable — runs remain in memory */
    }
  }, [runs]);

  const def = definitions.find((d) => d.id === selected);

  const persist = (updated: WorkflowRun) =>
    setRuns((prev) => ({
      ...prev,
      [updated.workflowId]: [
        updated,
        ...(prev[updated.workflowId] ?? []).filter((r) => r.id !== updated.id),
      ],
    }));

  const servicesFor = (run: WorkflowRun): EngineServices => ({
    user: getStorageScope() ?? 'local-operator',
    now,
    aiRunner: async (prompt) => ({
      summary: prompt,
      note: 'Local deterministic stand-in — connect an AI provider for real processing.',
    }),
    executor: async (step, values, outputs) => {
      // Only drafts are executed here. Sending is deferred to the official API.
      if (step.actionId === 'campaign.draft') {
        const campaign = addCampaign({
          name: `Draft from ${String(values.item ?? 'workflow')}`,
          message: String(
            (outputs['triage'] as { summary?: unknown } | undefined)?.summary ?? 'Restock note draft',
          ),
          dryRun: true,
        });
        return { campaignId: campaign.id, draftOnly: true };
      }
      if (step.actionId === 'campaign.send') {
        throw new Error(
          'Workflow-based sending is not connected. Use the Official Messaging page to send an approved template.',
        );
      }
      return { recorded: step.label };
    },
  });

  const start = () => {
    if (!def) return;
    const check = validateInputs(def, inputs);
    if (!check.ok) {
      setMessage(check.errors.join(' '));
      return;
    }
    const run = createRun(def, inputs, `run-${Date.now()}`, now);
    persist(run);
    setMessage('Run created. Advance one step at a time below.');
  };

  const advance = async (run: WorkflowRun) => {
    if (!def) return;
    setBusy(true);
    try {
      persist(await advanceRun(def, run, servicesFor(run)));
      setMessage('');
    } catch (err) {
      setMessage(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const runList = def ? runs[def.id] ?? [] : [];

  return (
    <section className="mt-8 space-y-4" aria-label="Workflows">
      <header>
        <h2 className="section-title">Workflows</h2>
        <p className="mt-1 text-sm text-ink-500">
          Triggered, validated, approved and recorded. Steps advance under your control.
        </p>
      </header>

      <div className="card p-6">
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-ink-500">
              Workflow
            </label>
            <Select value={selected} onChange={(e) => { setSelected(e.target.value); setInputs({}); setMessage(''); }}>
              <option value="">Select a workflow…</option>
              {definitions.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name} · {d.trigger}
                </option>
              ))}
            </Select>
          </div>
          <div className="flex items-end">
            <Button onClick={start} disabled={!def}>Create run</Button>
          </div>
        </div>

        {def && (
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            {def.inputs.map((f) => (
              <Input
                key={f.key}
                label={f.label}
                type={f.kind === 'number' ? 'number' : 'text'}
                value={String(inputs[f.key] ?? '')}
                onChange={(e) =>
                  setInputs((prev) => ({ ...prev, [f.key]: f.kind === 'number' ? Number(e.target.value) : e.target.value }))
                }
              />
            ))}
          </div>
        )}

        {message && <p className="mt-3 text-xs text-rose-300">{message}</p>}

        {def && (
          <ol className="mt-4 space-y-1 text-xs text-ink-500">
            {def.steps.map((s, i) => {
              const tier = s.actionId ? classifyAction(s.actionId).tier : 1;
              return (
                <li key={s.id}>
                  {i + 1}. {s.label}{' '}
                  <Badge variant={tier === 4 ? 'warning' : 'muted'} size="sm">tier {tier}</Badge>
                </li>
              );
            })}
          </ol>
        )}
      </div>

      {runList.map((run) => {
        const step = def?.steps[run.nextStep];
        const needsApproval = !!step && (step.actionId ? classifyAction(step.actionId).tier === 4 : step.kind === 'validate' && false);
        return (
          <div key={run.id} className="card p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="font-mono text-xs text-ink-500">{run.id}</p>
                <p className="text-sm font-semibold text-ink-900">
                  Step {run.nextStep + 1} of {def?.steps.length} · attempt {run.attempt}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <Badge variant={run.status === 'succeeded' ? 'success' : run.status === 'failed' ? 'danger' : 'info'} size="sm">
                  {run.status}
                </Badge>
                <Badge variant={historyIntact(run) ? 'success' : 'danger'} size="sm">
                  {historyIntact(run) ? 'history intact' : 'history broken'}
                </Badge>
              </div>
            </div>

            {run.error && <p className="mt-3 text-xs text-rose-300">{run.error.message}</p>}

            <div className="mt-4 flex flex-wrap gap-2">
              {run.status === 'awaiting_approval' && step && (
                <Button size="sm" onClick={() => {
                  if (!def) return;
                  persist(approveStep(run, step.id, servicesFor(run)));
                }}>
                  Approve “{step.label}”
                </Button>
              )}
              {run.status !== 'succeeded' && run.status !== 'cancelled' && (
                <Button size="sm" variant="secondary" loading={busy} onClick={() => void advance(run)}>
                  {needsApproval && !run.approvals[step?.id ?? ''] ? 'Check approval' : 'Advance step'}
                </Button>
              )}
              {run.status === 'failed' && (
                <Button size="sm" onClick={() => persist(retryRun(run))}>Retry</Button>
              )}
              {run.status !== 'succeeded' && run.status !== 'cancelled' && (
                <Button size="sm" variant="ghost" onClick={() => persist(cancelRun(run, servicesFor(run)))}>
                  Cancel
                </Button>
              )}
            </div>

            {run.activity.length > 0 && (
              <details className="mt-4">
                <summary className="cursor-pointer text-xs font-semibold uppercase tracking-wider text-ink-500">
                  Activity ({run.activity.length})
                </summary>
                <ul className="mt-2 space-y-1">
                  {[...run.activity].reverse().map((e, i) => (
                    <li key={i} className="rounded-lg border border-white/10 px-3 py-1.5 font-mono text-[11px] text-ink-500">
                      {e.action} · {JSON.parse(e.payload).decision} · {e.createdAt.slice(11, 19)}
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </div>
        );
      })}
    </section>
  );
};
