import * as React from 'react';
import { Send, Plus, Trash2, PlayCircle, FlaskConical, CheckCircle2, Info } from 'lucide-react';
import { useWorkOSWholesalerStore } from '@/store/workosStore';
import { Badge, Button, Input, Modal, Textarea, Select, Empty, Progress } from '@/shared/components/ui';
import { PageBody, PageHeader, Panel } from '@/shared/components/layout/Page';
import { formatRelative } from '@/shared/utils/date';
import { TRANSPORT_CAPABILITIES, describeCampaignOutcome } from '../transport';
import { cn } from '@/shared/utils/cn';

const STATUS_VARIANT: Record<string, 'muted' | 'info' | 'warning' | 'success' | 'danger'> = {
  draft: 'muted',
  scheduled: 'info',
  running: 'warning',
  paused: 'muted',
  completed: 'success',
  cancelled: 'muted',
  failed: 'danger',
};

/**
 * Bulk + targeted messaging.
 *
 * Sending is simulated: `runCampaign` honours dry-run, throttling and retries,
 * and records one message log per attempt. A live transport would replace the
 * retry loop inside `runCampaign`.
 */
export const CampaignsPage: React.FC = () => {
  const {
    whatsappCampaigns,
    audienceContacts,
    audienceLists,
    messageTemplates,
    appSettings,
    addCampaign,
    deleteCampaign,
    runCampaign,
    updateCampaign,
    pushToast,
    toggleContactOptIn,
  } = useWorkOSWholesalerStore();

  const [open, setOpen] = React.useState(false);
  const [runningId, setRunningId] = React.useState<string | null>(null);

  const [name, setName] = React.useState('');
  const [message, setMessage] = React.useState('');
  const [templateId, setTemplateId] = React.useState('');
  const [audienceListId, setAudienceListId] = React.useState('');
  const [useAll, setUseAll] = React.useState(false);
  const [dryRun, setDryRun] = React.useState(true);
  const [throttleMs, setThrottleMs] = React.useState(appSettings.whatsapp.throttleMs);

  const activeTemplate = messageTemplates.find((t) => t.id === templateId);

  const optedInContacts = audienceContacts.filter((c) => c.optedIn && !c.blocked && !c.optedOutAt);
  const nonOptedInContacts = audienceContacts.filter((c) => !c.optedIn || c.optedOutAt);
  const hasNonOptedIn = nonOptedInContacts.length > 0;

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    if (!dryRun && hasNonOptedIn) {
      // Require explicit confirmation before sending to non-opted-in contacts.
      // WhatsApp treats unsolicited messaging as a ban-worthy offence.
      if (
        !window.confirm(
          `${hasNonOptedIn} of ${audienceContacts.length} contacts have not opted in to WhatsApp messages. ` +
            'Sending to them risks a number ban. Continue anyway?',
        )
      ) {
        return;
      }
    }
    addCampaign({
      name: name.trim(),
      message: activeTemplate ? activeTemplate.content : message,
      templateId: templateId || undefined,
      audienceListId: audienceListId || undefined,
      useAll,
      dryRun,
      throttleMs,
    });
    setName('');
    setMessage('');
    setTemplateId('');
    setAudienceListId('');
    setOpen(false);
    setUseAll(false);
    setDryRun(true);
    setThrottleMs(appSettings.whatsapp.throttleMs);
  };

  const run = async (id: string) => {
    setRunningId(id);
    try {
      const done = await runCampaign(id);
      pushToast(
        {
          kind: 'info',
          title: done.status === 'completed' ? 'Campaign run finished' : 'Campaign updated',
          body: describeCampaignOutcome(done.recipients, 'deep-link'),
        },
      );
    } catch (err) {
      pushToast({
        kind: 'error',
        title: 'Campaign failed',
        body: err instanceof Error ? err.message : 'Unknown error',
      });
    } finally {
      setRunningId(null);
    }
  };

  return (
    <PageBody>
      <PageHeader
        eyebrow="WhatsApp"
        eyebrowIcon={<Send className="h-3.5 w-3.5" />}
        title="Campaigns"
        description="Send to a segment, selected contacts, or everyone."
        actions={
          <Button leftIcon={<Plus className="h-4 w-4" />} onClick={() => setOpen(true)}>
            New campaign
          </Button>
        }
      />

      {/* transport capability */}
      <div className="mb-4 grid gap-3 sm:grid-cols-2">
        {(Object.keys(TRANSPORT_CAPABILITIES) as Array<keyof typeof TRANSPORT_CAPABILITIES>).map(
          (kind) => {
            const cap = TRANSPORT_CAPABILITIES[kind];
            return (
              <div
                key={kind}
                className={cn(
                  'rounded-xl2 border p-4 text-sm',
                  cap.available
                    ? 'border-white/[0.12] bg-white/[0.10] text-ink-500'
                    : 'border-white/10 bg-surface-soft text-ink-600',
                )}
              >
                <p className="flex items-center gap-2 font-semibold">
                  {cap.available ? (
                    <CheckCircle2 className="h-4 w-4 text-ink-500" />
                  ) : (
                    <Info className="h-4 w-4 text-ink-600" />
                  )}
                  {cap.label}
                  <Badge variant={cap.available ? 'success' : 'muted'} size="sm">
                    {cap.available ? 'active' : 'not in this build'}
                  </Badge>
                </p>
                <p className="mt-1.5 leading-relaxed">{cap.detail}</p>
              </div>
            );
          },
        )}
      </div>

      {whatsappCampaigns.length === 0 ? (
        <Empty
          title="No campaigns yet"
          description="Compose a message, pick an audience, and run it as a dry run first."
          icon={<Send className="h-7 w-7" />}
          action={<Button onClick={() => setOpen(true)}>Create campaign</Button>}
        />
      ) : (
        <div className="space-y-4">
          {whatsappCampaigns.map((c) => {
            const pct = c.total ? Math.round(((c.sent + c.failed + c.skipped) / c.total) * 100) : 0;
            return (
              <Panel
                key={c.id}
                title={
                  <span className="flex flex-wrap items-center gap-2">
                    {c.name}
                    <Badge variant={STATUS_VARIANT[c.status] ?? 'muted'} size="sm">
                      {c.status}
                    </Badge>
                    {c.dryRun ? (
                      <Badge variant="warning" size="sm">
                        <FlaskConical className="h-3 w-3" />
                        Dry run
                      </Badge>
                    ) : null}
                  </span>
                }
                description={`${c.total} recipient${c.total === 1 ? '' : 's'} · ${c.throttleMs}ms throttle · ${c.maxRetries} retries`}
                actions={
                  <>
                    {c.status !== 'running' ? (
                      <Button
                        size="sm"
                        leftIcon={<PlayCircle className="h-3.5 w-3.5" />}
                        loading={runningId === c.id}
                        onClick={() => void run(c.id)}
                      >
                        Run
                      </Button>
                    ) : (
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => updateCampaign(c.id, { status: 'paused' })}
                      >
                        Pause
                      </Button>
                    )}
                    <button
                      type="button"
                      className="btn-icon btn-icon-sm text-ink-600 hover:bg-rose-500/[0.12] hover:text-rose-300"
                      onClick={() => deleteCampaign(c.id)}
                      aria-label={`Delete ${c.name}`}
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </>
                }
              >
                <p className="whitespace-pre-wrap rounded-xl border border-white/10 bg-surface-soft p-3 text-sm text-ink-700">
                  {c.message || <span className="italic text-ink-600">No message body</span>}
                </p>

                <div className="mt-4 space-y-3">
                  <Progress value={pct} variant={c.status === 'running' ? 'warning' : 'success'} size="sm" />
                  <div className="grid grid-cols-4 gap-2 text-center">
                    {[
                      { k: 'Total', v: c.total, tone: 'text-ink-900' },
                      { k: 'Sent', v: c.sent, tone: 'text-ink-500' },
                      { k: 'Skipped', v: c.skipped, tone: 'text-ink-700' },
                      { k: 'Failed', v: c.failed, tone: 'text-rose-300' },
                    ].map((s) => (
                      <div key={s.k} className="rounded-xl bg-surface-soft px-3 py-2">
                        <div className={cn('text-lg font-bold', s.tone)}>{s.v}</div>
                        <div className="text-[11px] uppercase tracking-wider text-ink-500">{s.k}</div>
                      </div>
                    ))}
                  </div>
                  {c.completedAt ? (
                    <p className="text-xs text-ink-500">Completed {formatRelative(c.completedAt)}</p>
                  ) : null}
                </div>

                {c.recipients.length > 0 ? (
                  <details className="mt-4">
                    <summary className="cursor-pointer text-xs font-semibold uppercase tracking-wider text-ink-500">
                      Recipients ({c.recipients.length})
                    </summary>
                    <ul className="mt-2 space-y-1">
                      {c.recipients.map((r) => (
                        <li
                          key={r.contactId}
                          className="flex items-center justify-between rounded-lg border border-white/10 px-3 py-1.5 text-xs"
                        >
                          <span className="text-ink-800">
                            {r.name} <span className="font-mono text-ink-500">{r.phone}</span>
                          </span>
                          <span className="flex items-center gap-2">
                            {r.retries > 0 ? (
                              <span className="text-ink-600">{r.retries} retries</span>
                            ) : null}
                            <Badge
                              size="sm"
                              variant={
                                r.status === 'sent'
                                  ? 'success'
                                  : r.status === 'failed'
                                    ? 'danger'
                                    : 'muted'
                              }
                            >
                              {r.status}
                            </Badge>
                          </span>
                        </li>
                      ))}
                    </ul>
                  </details>
                ) : null}
              </Panel>
            );
          })}
        </div>
      )}

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="New campaign"
        description="Recipients resolve from the selected segment, or all contacts."
        size="lg"
      >
        <form onSubmit={submit} className="space-y-4">
          <Input
            label="Campaign name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="October wholesale restock"
            required
          />

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-ink-500">
                Audience
              </label>
              <Select
                value={audienceListId}
                onChange={(e) => setAudienceListId(e.target.value)}
              >
                <option value="">Select a segment…</option>
                {audienceLists.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name} ({l.contactIds.length})
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-ink-500">
                Template (optional)
              </label>
              <Select value={templateId} onChange={(e) => setTemplateId(e.target.value)}>
                <option value="">Write a custom message</option>
                {messageTemplates.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </Select>
            </div>
          </div>

          <Textarea
            label="Message"
            rows={5}
            value={activeTemplate ? activeTemplate.content : message}
            onChange={(e) => setMessage(e.target.value)}
            disabled={!!activeTemplate}
            placeholder="Hi {{name}}, {{item}} just arrived at ₹{{price}}."
            hint={
              activeTemplate
                ? `Using template "${activeTemplate.name}" — variables: ${activeTemplate.variables.join(', ')}`
                : 'Double-brace placeholders are substituted per recipient.'
            }
          />

          <div className="grid gap-4 sm:grid-cols-2">
            <Input
              label="Throttle (ms)"
              type="number"
              min={1000}
              max={5000}
              step={100}
              value={throttleMs}
              onChange={(e) => setThrottleMs(Number(e.target.value) || 1200)}
              hint="Delay between sends. WhatsApp bans numbers that send too fast — 1000ms is the enforced floor."
            />
            <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-white/10 p-3">
              <input
                type="checkbox"
                checked={dryRun}
                onChange={(e) => setDryRun(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-white/[0.14] text-brand-600 focus:ring-brand-500/40"
              />
              <span>
                <span className="block text-sm font-medium text-ink-900">Dry run</span>
                <span className="block text-xs text-ink-500">
                  Log every recipient without sending. Recommended first.
                </span>
              </span>
            </label>
          </div>

          <label className="flex cursor-pointer items-center gap-2 text-sm text-ink-700">
            <input
              type="checkbox"
              checked={useAll}
              onChange={(e) => setUseAll(e.target.checked)}
              className="h-4 w-4 rounded border-white/[0.14] text-brand-600 focus:ring-brand-500/40"
            />
            Also include every contact (not just the selected segment)
          </label>

          <p className="text-xs text-ink-500">
            {audienceContacts.length} contact{audienceContacts.length === 1 ? '' : 's'} available.
            {optedInContacts.length > 0 && (
              <span className="ml-2 text-sm text-ink-500">
                · {optedInContacts.length} opted in
              </span>
            )}
            {hasNonOptedIn && !dryRun && (
              <span className="ml-2 text-xs text-rose-300 font-medium">
                · {nonOptedInContacts.length} not opted in — sending blocked
              </span>
            )}
            {!dryRun && hasNonOptedIn && (
              <span className="ml-2 text-xs text-rose-300 font-medium">
                · Confirm required before sending
              </span>
            )}
          </p>

          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={!name.trim()}>
              Create campaign
            </Button>
          </div>
        </form>
      </Modal>
    </PageBody>
  );
};
