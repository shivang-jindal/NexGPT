/**
 * Official Business Platform messaging console.
 *
 * Uses Meta's supported Cloud API through the sidecar. Read-only operations
 * (status, templates, preview) are available freely. Sending requires a
 * recorded human approval and is template-only — no free-form broadcast.
 */
import * as React from 'react';
import { Badge, Button, Input, Select } from '@/shared/components/ui';
import { PageBody, PageHeader, Panel } from '@/shared/components/layout/Page';
import {
  getOfficialStatus,
  listOfficialTemplates,
  previewOfficial,
  sendOfficial,
  fetchDeliveryEvents,
  applyDeliveryEvents,
  type OfficialStatus,
  type OfficialTemplate,
} from '../official';
import { checkAction } from '@/modules/business/permissions';
import { useWorkOSWholesalerStore } from '@/store/workosStore';

export const OfficialMessagingPage: React.FC = () => {
  const messages = useWorkOSWholesalerStore((s) => s.whatsappMessageLogs);
  const addMessageLog = useWorkOSWholesalerStore((s) => s.addMessageLog);
  const updateMessageLog = useWorkOSWholesalerStore((s) => s.updateMessageLog);
  const [status, setStatus] = React.useState<OfficialStatus | null>(null);
  const [templates, setTemplates] = React.useState<OfficialTemplate[]>([]);
  const [selected, setSelected] = React.useState('');
  const [to, setTo] = React.useState('');
  const [values, setValues] = React.useState<Record<string, string>>({});
  const [preview, setPreview] = React.useState('');
  const [approved, setApproved] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [message, setMessage] = React.useState('');

  React.useEffect(() => {
    let alive = true;
    void getOfficialStatus().then((s) => { if (alive) setStatus(s); }).catch(() => undefined);
    void listOfficialTemplates().then((t) => { if (alive) setTemplates(t); }).catch(() => undefined);
    return () => { alive = false; };
  }, []);

  const template = templates.find((t) => t.name === selected);
  const gate = checkAction('campaign.send', approved);

  const doPreview = async () => {
    if (!template) return;
    try {
      const r = await previewOfficial(template, values);
      setPreview(r.text);
    } catch (err) {
      setMessage(err instanceof Error ? err.message : String(err));
    }
  };

  /**
   * Pulls Meta's stored delivery statuses and merges them into the local log.
   *
   * The merge is by `messageId`; `applyDeliveryEvents` returns a new array, so
   * only the rows that actually changed are written back to the store.
   */
  const syncStatuses = async () => {
    setBusy(true);
    setMessage('');
    try {
      const events = await fetchDeliveryEvents();
      const merged = applyDeliveryEvents(messages, events);
      let changed = 0;
      merged.forEach((m, i) => {
        if (m !== messages[i]) {
          updateMessageLog(m.id, { status: m.status });
          changed++;
        }
      });
      setMessage(
        events.length === 0
          ? 'No delivery events recorded yet.'
          : `Applied ${events.length} event(s); ${changed} message(s) updated.`,
      );
    } catch (err) {
      setMessage(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const doSend = async (dryRun: boolean) => {
    setBusy(true);
    setMessage('');
    try {
      const r = await sendOfficial({
        to,
        templateName: selected,
        language: template?.language || 'en',
        // The template definition travels with the send so the sidecar can
        // build Meta's body parameters from the values below.
        template,
        values,
        dryRun,
        approved,
        idempotencyKey: `${to}:${selected}:${JSON.stringify(values)}`,
      });
      if (!r.ok) {
        setMessage(r.error ?? 'Send refused.');
      } else if (r.dryRun) {
        setMessage('Dry run complete — no message sent.');
      } else {
        // Record the send so Meta's later delivered/read webhook events have
        // something to update. Without this the status feed had no matching row.
        addMessageLog({
          phone: to,
          body: preview || `Template: ${selected}`,
          direction: 'outbound',
          status: 'sent',
          messageId: r.messageId ?? undefined,
        });
        setMessage(`Sent. Message id: ${r.messageId ?? 'unknown'}`);
      }
    } catch (err) {
      setMessage(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <PageBody>
      <PageHeader
        eyebrow="WhatsApp"
        title="Official Business Platform"
        description="Meta Cloud API — approved templates only, consent required, every send auditable."
      />

      <Panel title="Connection" className="mb-4">
        {status ? (
          <>
            <Badge variant={status.configured ? 'success' : 'warning'} size="sm">
              {status.configured ? 'configured' : `missing: ${status.missing.join(', ')}`}
            </Badge>
            <p className="mt-2 text-xs text-ink-500">
              API version {status.version} · token present: {String(status.tokenPresent)}
            </p>
          </>
        ) : (
          <p className="text-sm text-ink-500">Checking the sidecar adapter…</p>
        )}
        {/* Outside the status branch on purpose: this is static information,
            and a warning about which bridge is deprecated should not depend on
            a network call succeeding. */}
        <p className="mt-1 text-xs text-ink-500">
          Legacy bridge: whatsapp-web.js (unofficial) — deprecated, not used for new sends.
        </p>
      </Panel>

      <Panel title="Compose from an approved template">
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-ink-500">
              Template
            </label>
            <Select value={selected} onChange={(e) => { setSelected(e.target.value); setPreview(''); }}>
              <option value="">Select a template…</option>
              {templates.filter((t) => t.status === 'APPROVED').map((t) => (
                <option key={t.id} value={t.name}>{t.name} ({t.language})</option>
              ))}
            </Select>
          </div>
          <Input
            label="Recipient (E.164)"
            value={to}
            onChange={(e) => setTo(e.target.value)}
            placeholder="+919876543210"
          />
        </div>

        {template && (
          <p className="mt-3 text-xs text-ink-500">
            Components: {template.components.length} · only approved templates can be sent.
          </p>
        )}

        <div className="mt-4">
          <Button size="sm" variant="secondary" onClick={() => void doPreview()} disabled={!template}>
            Preview
          </Button>
        </div>

        {preview && (
          <pre className="mt-3 whitespace-pre-wrap rounded-xl border border-white/10 bg-surface-soft p-3 text-sm text-ink-800">
            {preview}
          </pre>
        )}

        <label className="mt-4 flex cursor-pointer items-start gap-3 rounded-xl border border-white/10 p-3">
          <input
            type="checkbox"
            checked={approved}
            onChange={(e) => setApproved(e.target.checked)}
            className="mt-0.5 h-4 w-4 rounded border-white/[0.14]"
          />
          <span>
            <span className="block text-sm font-medium text-ink-900">Approve this external send</span>
            <span className="block text-xs text-ink-500">{gate.reason}</span>
          </span>
        </label>

        <div className="mt-4 flex flex-wrap gap-2">
          <Button size="sm" variant="secondary" loading={busy} onClick={() => void doSend(true)} disabled={!selected || !to}>
            Dry run
          </Button>
          <Button size="sm" loading={busy} onClick={() => void doSend(false)} disabled={!selected || !to || !approved}>
            Send via official API
          </Button>
          <Button size="sm" variant="outline" loading={busy} onClick={() => void syncStatuses()}>
            Sync delivery status
          </Button>
        </div>

        {message && <p className="mt-3 text-xs text-rose-300">{message}</p>}

        <p className="mt-4 text-xs text-ink-500">
          {messages.length} messages in the local log. Meta-reported delivery statuses are merged by message id.
        </p>
      </Panel>
    </PageBody>
  );
};

export { applyDeliveryEvents };
