/**
 * Live state of the WhatsApp auto-reply engine, and the one button that
 * publishes the compiled rules to it.
 *
 * The engine runs inside the sidecar because that is where inbound messages
 * arrive. This panel is the operator's view of it: whether it is reachable,
 * whether it is switched on, what it currently holds, and a dry run against its
 * real rule set. Nothing here sends a message.
 */
import * as React from 'react';
import { AlertTriangle, CheckCircle2, RefreshCw, Send, ShieldCheck } from 'lucide-react';
import { Badge, Button, Input } from '@/shared/components/ui';
import { Panel } from '@/shared/components/layout/Page';
import {
  describeEngineReason,
  previewEngine,
  readEngine,
  setEngineEnabled,
  writeEngine,
  type EngineState,
} from './engine';
import type { EngineRule, SkippedRule } from './engineRules';

export interface EnginePanelProps {
  /** Deliverable rules compiled from the local rule set. */
  compiled: EngineRule[];
  /** Rules that cannot run in the engine, with the reason. */
  skipped: SkippedRule[];
  /** Called after the engine's master switch changes, to mirror it locally. */
  onEnabledChange?: (enabled: boolean) => void;
}

export const EnginePanel: React.FC<EnginePanelProps> = ({ compiled, skipped, onEnabledChange }) => {
  const [engine, setEngine] = React.useState<EngineState | null>(null);
  const [error, setError] = React.useState('');
  const [loading, setLoading] = React.useState(true);
  const [busy, setBusy] = React.useState(false);
  const [notice, setNotice] = React.useState('');
  const [probe, setProbe] = React.useState('');
  const [preview, setPreview] = React.useState<{ reply: string | null; text: string } | null>(null);

  const refresh = React.useCallback(async () => {
    setLoading(true);
    const result = await readEngine();
    if (result.ok) {
      setEngine(result.value);
      setError('');
    } else {
      setEngine(null);
      setError(result.error);
    }
    setLoading(false);
  }, []);

  React.useEffect(() => {
    void refresh();
  }, [refresh]);

  const toggle = async (enabled: boolean) => {
    setBusy(true);
    const result = await setEngineEnabled(enabled);
    if (result.ok) {
      setEngine((prev) => (prev ? { ...prev, enabled: result.value.enabled } : prev));
      onEnabledChange?.(result.value.enabled);
      setNotice(`Engine ${result.value.enabled ? 'switched on' : 'switched off'}.`);
    } else {
      setNotice(result.error);
    }
    setBusy(false);
  };

  const apply = async () => {
    setBusy(true);
    const result = await writeEngine({ rules: compiled });
    if (result.ok) {
      const delivered = result.value.rules.length;
      setNotice(
        skipped.length
          ? `Published ${delivered} rule(s). ${skipped.length} rule(s) stay local-only: ${skipped
              .map((s) => s.name)
              .join(', ')}.`
          : `Published ${delivered} rule(s) to the engine.`,
      );
      await refresh();
    } else {
      setNotice(result.error);
    }
    setBusy(false);
  };

  const runPreview = async () => {
    const body = probe.trim();
    if (!body) return;
    setBusy(true);
    const result = await previewEngine({ body });
    setPreview(
      result.ok
        ? {
            reply: result.value.reply,
            text: `${describeEngineReason(result.value.reason)}${
              result.value.rule ? ` Rule: ${result.value.rule.name}.` : ''
            }`,
          }
        : { reply: null, text: result.error },
    );
    setBusy(false);
  };

  return (
    <Panel
      className="mb-4"
      title={
        <span className="flex items-center gap-2">
          <ShieldCheck className="h-4 w-4" /> WhatsApp auto-reply engine
        </span>
      }
      description="Runs in the local backend and answers inbound messages even while this page is closed."
      actions={
        <Button size="sm" variant="ghost" leftIcon={<RefreshCw className="h-3.5 w-3.5" />} onClick={() => void refresh()} loading={loading}>
          Refresh
        </Button>
      }
    >
      {loading && !engine ? (
        <p className="text-sm text-ink-500">Checking the local backend…</p>
      ) : error ? (
        <div className="flex items-start gap-3 rounded-xl border border-amber-500/30 bg-amber-500/[0.06] p-4">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
          <div className="min-w-0">
            <p className="text-sm font-medium text-ink-900">The local backend is not running.</p>
            <p className="mt-1 text-xs text-ink-500">
              Rules can still be written and tested locally below, but nothing is delivered to WhatsApp
              until the backend is running. {error}
            </p>
          </div>
        </div>
      ) : engine ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-white/10 bg-surface px-3 py-2 text-xs font-medium text-ink-700">
              <input
                type="checkbox"
                checked={engine.enabled}
                disabled={busy}
                onChange={(e) => void toggle(e.target.checked)}
                className="h-4 w-4 rounded border-white/[0.14] text-brand-600 focus:ring-brand-500/40"
              />
              Engine {engine.enabled ? 'on' : 'off'}
            </label>
            <Badge variant={engine.rules.length ? 'info' : 'muted'} size="sm">
              {engine.rules.length} live rule(s)
            </Badge>
            <Badge variant={engine.recent.length ? 'muted' : 'muted'} size="sm">
              {engine.recent.length} recent decision(s)
            </Badge>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => void apply()}
              loading={busy}
              disabled={compiled.length === 0}
            >
              Apply local rules
            </Button>
          </div>

          <p className="text-xs text-ink-500">
            Applying replaces the engine&apos;s rule set with the {compiled.length} deliverable rule(s)
            below. {skipped.length ? `${skipped.length} rule(s) stay local-only and are listed with their reason.` : 'Every local rule is deliverable.'}
          </p>

          {engine.rules.length > 0 ? (
            <details>
              <summary className="cursor-pointer text-xs font-semibold uppercase tracking-wider text-ink-500">
                What the engine currently holds
              </summary>
              <ul className="mt-2 space-y-1">
                {engine.rules.map((r) => (
                  <li key={r.id} className="rounded-lg border border-white/10 px-3 py-1.5 text-xs text-ink-600">
                    <span className="font-medium text-ink-900">{r.name}</span>
                    {r.enabled ? '' : ' · disabled'} · {r.matchType}
                    {r.matchText ? ` "${r.matchText}"` : ''}
                    {r.promptOperator ? ' · asks for a human' : ''}
                    {r.reply ? ` · replies "${r.reply.slice(0, 40)}${r.reply.length > 40 ? '…' : ''}"` : ''}
                  </li>
                ))}
              </ul>
            </details>
          ) : null}

          <div className="flex flex-wrap items-end gap-2">
            <Input
              value={probe}
              onChange={(e) => {
                setProbe(e.target.value);
                setPreview(null);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void runPreview();
              }}
              placeholder="Do you have lehenga sets in stock?"
              aria-label="Message to test against the engine"
              className="max-w-lg flex-1"
            />
            <Button size="sm" variant="secondary" leftIcon={<Send className="h-3.5 w-3.5" />} onClick={() => void runPreview()} disabled={!probe.trim()} loading={busy}>
              Test engine
            </Button>
          </div>
          {preview ? (
            <p className="flex items-start gap-2 text-xs text-ink-600">
              <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-ink-500" />
              <span>
                {preview.text}
                {preview.reply ? (
                  <span className="mt-1 block rounded-lg border border-white/10 bg-surface-soft p-2 text-ink-800">
                    Would reply: “{preview.reply}”
                  </span>
                ) : null}
              </span>
            </p>
          ) : null}

          {notice ? <p className="text-xs text-ink-600">{notice}</p> : null}
        </div>
      ) : null}
    </Panel>
  );
};
