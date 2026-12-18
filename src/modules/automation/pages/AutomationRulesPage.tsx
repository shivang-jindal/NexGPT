import * as React from 'react';
import { Workflow, Plus, Trash2, ToggleLeft, ToggleRight, AlertTriangle } from 'lucide-react';
import { useWorkOSWholesalerStore } from '@/store/workosStore';
import { evaluateRule } from '@/modules/automation/utils/rulesEngine';
import { Badge, Button, Input, Modal, Select, Textarea, Empty } from '@/shared/components/ui';
import { PageBody, PageHeader, Panel } from '@/shared/components/layout/Page';
import { EnginePanel } from '../EnginePanel';
import { compileAutomationRules } from '../engineRules';
import type { AutomationRule, MatchType } from '@/shared/types';

const MATCH_TYPES: Array<{ value: MatchType; label: string; hint: string }> = [
  { value: 'contains', label: 'Contains', hint: 'Message contains the text' },
  { value: 'exact', label: 'Exact match', hint: 'Message equals the text' },
  { value: 'startsWith', label: 'Starts with', hint: 'Message begins with the text' },
  { value: 'endsWith', label: 'Ends with', hint: 'Message ends with the text' },
  { value: 'regex', label: 'Regex', hint: 'Regular expression match' },
  { value: 'intent', label: 'Intent', hint: 'Question/pricing/stock heuristics' },
];

const ACTIONS = [
  { value: 'reply_text', label: 'Reply with fixed text' },
  { value: 'reply_template', label: 'Reply with template' },
  { value: 'reply_ai', label: 'Reply using AI' },
  { value: 'ask_operator', label: 'Ask the operator' },
  { value: 'flag', label: 'Flag for review' },
  { value: 'ignore', label: 'Ignore' },
] as const;

/** Question/intent matching rules that drive inbound auto-replies. */
export const AutomationRulesPage: React.FC = () => {
  const { automationRules, messageTemplates, stockItems, appSettings, addAutomationRule, updateAutomationRule, deleteAutomationRule, updateAppSettings } =
    useWorkOSWholesalerStore();

  const [open, setOpen] = React.useState(false);
  const [probe, setProbe] = React.useState('');
  const [probeResults, setProbeResults] = React.useState<Record<string, boolean> | null>(null);

  const [name, setName] = React.useState('');
  const [matchType, setMatchType] = React.useState<MatchType>('intent');
  const [matchValue, setMatchValue] = React.useState('');
  const [action, setAction] = React.useState<AutomationRule['action']>('ask_operator');
  const [replyText, setReplyText] = React.useState('');
  const [templateId, setTemplateId] = React.useState('');
  const [stockItemId, setStockItemId] = React.useState('');
  const [oos, setOos] = React.useState(false);
  const [enabled, setEnabled] = React.useState(true);
  const [priority, setPriority] = React.useState(100);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    addAutomationRule({
      name: name.trim(),
      matchType,
      matchValue,
      action,
      replyText: replyText || undefined,
      templateId: templateId || undefined,
      outOfStockPrompt: oos,
      outOfStockDefault: oos ? 'reply_not_available' : undefined,
      conditions: oos && stockItemId ? { stockItemId, stockMustBeOutOfStock: true } : {},
      enabled,
      priority,
    });
    setName('');
    setMatchValue('');
    setReplyText('');
    setTemplateId('');
    setStockItemId('');
    setOos(false);
    setOpen(false);
  };

  const runProbe = () => {
    const text = probe.trim();
    if (!text) return;
    const results: Record<string, boolean> = {};
    for (const r of automationRules) results[r.id] = evaluateRule(r, text);
    setProbeResults(results);
  };

  const compiled = React.useMemo(
    () => compileAutomationRules({ rules: automationRules, templates: messageTemplates, stockItems }),
    [automationRules, messageTemplates, stockItems],
  );
  const skippedById = React.useMemo(
    () => new Map(compiled.skipped.map((s) => [s.ruleId, s.reason])),
    [compiled.skipped],
  );

  return (
    <PageBody>
      <PageHeader
        eyebrow="Automation"
        eyebrowIcon={<Workflow className="h-3.5 w-3.5" />}
        title="Automation Rules"
        description="Match inbound questions and decide what to do: reply, ask the operator, or flag. Only keyword and fixed-reply rules can be delivered to the WhatsApp engine; the rest stay in the local tester and say why."
        actions={
          <Button leftIcon={<Plus className="h-4 w-4" />} onClick={() => setOpen(true)}>
            New rule
          </Button>
        }
      />

      <EnginePanel
        compiled={compiled.rules}
        skipped={compiled.skipped}
        onEnabledChange={(enabled) =>
          updateAppSettings({ automation: { ...appSettings.automation, enabled } })
        }
      />

      <Panel
        className="mb-4"
        title="Test a message"
        description="Dry-run inbound text against the local rule model below. This does not contact WhatsApp."
      >
        <div className="flex flex-wrap items-end gap-2">
          <Input
            value={probe}
            onChange={(e) => {
              setProbe(e.target.value);
              setProbeResults(null);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') runProbe();
            }}
            placeholder="Do you have lehenga sets in stock?"
            className="max-w-lg flex-1"
          />
          <Button variant="secondary" onClick={runProbe} disabled={!probe.trim()}>
            Run rules
          </Button>
        </div>
        {probeResults ? (
          <div className="mt-3 flex flex-wrap gap-2">
            {automationRules.map((r) => (
              <Badge key={r.id} variant={probeResults[r.id] ? 'success' : 'muted'} size="sm">
                {r.name}: {probeResults[r.id] ? 'match' : 'no match'}
              </Badge>
            ))}
          </div>
        ) : null}
      </Panel>

      {automationRules.length === 0 ? (
        <Empty
          title="No rules yet"
          description="Add a rule to start auto-replying to common questions."
          icon={<Workflow className="h-7 w-7" />}
          action={<Button onClick={() => setOpen(true)}>Create rule</Button>}
        />
      ) : (
        <div className="space-y-3">
          {automationRules.map((r) => {
            const meta = MATCH_TYPES.find((t) => t.value === r.matchType);
            return (
              <Panel
                key={r.id}
                title={
                  <span className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs text-ink-600">#{r.priority}</span>
                    {r.name}
                    <Badge variant={r.enabled ? 'success' : 'muted'} size="sm">
                      {r.enabled ? 'enabled' : 'disabled'}
                    </Badge>
                    {r.outOfStockPrompt ? (
                      <Badge variant="warning" size="sm">
                        <AlertTriangle className="h-3 w-3" />
                        OOS prompt
                      </Badge>
                    ) : null}
                    {skippedById.has(r.id) ? (
                      <Badge variant="muted" size="sm" title={skippedById.get(r.id)}>
                        local only
                      </Badge>
                    ) : (
                      <Badge variant="success" size="sm" title="Can be delivered to the WhatsApp engine">
                        engine-ready
                      </Badge>
                    )}
                  </span>
                }
                description={`${meta?.label ?? r.matchType}${r.matchValue ? ` · "${r.matchValue}"` : ''} → ${r.action.replace('_', ' ')} · ${r.cooldownHours}h cooldown · max ${r.maxPerChatPerDay}/day`}
                actions={
                  <>
                    <button
                      type="button"
                      className="btn-icon btn-icon-sm text-ink-600 hover:bg-night-800 hover:text-ink-700"
                      onClick={() => updateAutomationRule(r.id, { enabled: !r.enabled })}
                      aria-label={r.enabled ? `Disable ${r.name}` : `Enable ${r.name}`}
                    >
                      {r.enabled ? <ToggleRight className="h-5 w-5" /> : <ToggleLeft className="h-5 w-5" />}
                    </button>
                    <button
                      type="button"
                      className="btn-icon btn-icon-sm text-ink-600 hover:bg-rose-500/[0.12] hover:text-rose-300"
                      onClick={() => deleteAutomationRule(r.id)}
                      aria-label={`Delete ${r.name}`}
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </>
                }
              >
                {r.replyText ? (
                  <p className="whitespace-pre-wrap rounded-xl border border-white/10 bg-surface-soft p-3 text-sm text-ink-700">
                    {r.replyText}
                  </p>
                ) : null}
                {r.templateId ? (
                  <p className="text-xs text-ink-500">
                    Template:{' '}
                    {messageTemplates.find((t) => t.id === r.templateId)?.name ?? r.templateId}
                  </p>
                ) : null}
                {r.conditions?.stockItemId ? (
                  <p className="mt-1 text-xs text-ink-500">
                    Only when out of stock:{' '}
                    {stockItems.find((s) => s.id === r.conditions.stockItemId)?.name ??
                      r.conditions.stockItemId}
                  </p>
                ) : null}
              </Panel>
            );
          })}
        </div>
      )}

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="New automation rule"
        description="Lower priority numbers are evaluated first."
        size="lg"
      >
        <form onSubmit={submit} className="space-y-4">
          <Input
            label="Rule name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Price question → offer rate"
            required
          />

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-ink-500">
                Match type
              </label>
              <Select value={matchType} onChange={(e) => setMatchType(e.target.value as MatchType)}>
                {MATCH_TYPES.map((t) => (
                  <option key={t.value} value={t.value}>
                    {t.label}
                  </option>
                ))}
              </Select>
              <p className="mt-1 text-xs text-ink-500">
                {MATCH_TYPES.find((t) => t.value === matchType)?.hint}
              </p>
            </div>
            <Input
              label="Match value"
              value={matchValue}
              onChange={(e) => setMatchValue(e.target.value)}
              placeholder={matchType === 'intent' ? 'optional keyword' : 'text to match'}
              hint="Leave blank to rely on the type's own heuristics."
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-ink-500">
                Action
              </label>
              <Select
                value={action}
                onChange={(e) => setAction(e.target.value as AutomationRule['action'])}
              >
                {ACTIONS.map((a) => (
                  <option key={a.value} value={a.value}>
                    {a.label}
                  </option>
                ))}
              </Select>
            </div>
            <Input
              label="Priority"
              type="number"
              min={1}
              max={999}
              value={priority}
              onChange={(e) => setPriority(Number(e.target.value) || 100)}
              hint="Lower runs first."
            />
          </div>

          {action === 'reply_text' ? (
            <Textarea
              label="Reply text"
              rows={3}
              value={replyText}
              onChange={(e) => setReplyText(e.target.value)}
              placeholder="Hi {{name}}, our current rate is ₹{{price}}."
            />
          ) : null}

          {action === 'reply_template' ? (
            <div>
              <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-ink-500">
                Template
              </label>
              <Select value={templateId} onChange={(e) => setTemplateId(e.target.value)}>
                <option value="">Select a template…</option>
                {messageTemplates.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </Select>
            </div>
          ) : null}

          <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-white/10 p-3">
            <input
              type="checkbox"
              checked={oos}
              onChange={(e) => setOos(e.target.checked)}
              className="mt-0.5 h-4 w-4 rounded border-white/[0.14] text-brand-600 focus:ring-brand-500/40"
            />
            <span>
              <span className="block text-sm font-medium text-ink-900">
                Prompt the operator when out of stock
              </span>
              <span className="block text-xs text-ink-500">
                Pauses the flow so a human can either reply "not available" or notify the owner to
                purchase.
              </span>
            </span>
          </label>

          {oos ? (
            <div>
              <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-ink-500">
                Watch stock item
              </label>
              <Select value={stockItemId} onChange={(e) => setStockItemId(e.target.value)}>
                <option value="">Any item</option>
                {stockItems.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </Select>
            </div>
          ) : null}

          <label className="flex cursor-pointer items-center gap-2 text-sm text-ink-700">
            <input
              type="checkbox"
              checked={enabled}
              onChange={(e) => setEnabled(e.target.checked)}
              className="h-4 w-4 rounded border-white/[0.14] text-brand-600 focus:ring-brand-500/40"
            />
            Enable immediately
          </label>

          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={!name.trim()}>
              Create rule
            </Button>
          </div>
        </form>
      </Modal>
    </PageBody>
  );
};
