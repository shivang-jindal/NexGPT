import * as React from 'react';
import { Sparkles, Plus, KeyRound, Trash2, RefreshCw, Check, ExternalLink, Zap } from 'lucide-react';
import { useGeminiKeyStore, useGeminiKeyPersistence } from '@/store/geminiKeyStore';
import { verifyAIKey } from '@/modules/ai/utils/aiClient';
import { PROVIDERS, PROVIDER_ORDER, getProvider } from '@/modules/ai/utils/aiProviders';
import {
  verifyGeminiKey,
  FREE_GEMINI_MODELS,
  GEMINI_KEY_URL,
  type GeminiKey,
} from '@/modules/ai/utils/geminiClient';
import { Badge, Button, Input, Modal, Empty, Panel } from '@/shared/components/ui';
import { PageBody, PageHeader } from '@/shared/components/layout/Page';
import { formatRelative } from '@/shared/utils/date';
import { cn } from '@/shared/utils/cn';

/**
 * Gemini key pool management.
 *
 * Deliberately Gemini-only: the whole assistant runs on one provider, so
 * offering a generic multi-provider registry here would be misleading. Keys
 * rotate automatically when one exhausts its free quota.
 */
export const AIProvidersPage: React.FC = () => {
  useGeminiKeyPersistence();

  const keys = useGeminiKeyStore((s) => s.keys);
  const activeKeyId = useGeminiKeyStore((s) => s.activeKeyId);
  const setActiveKey = useGeminiKeyStore((s) => s.setActiveKey);
  const markExhausted = useGeminiKeyStore((s) => s.markExhausted);
  const reviveKey = useGeminiKeyStore((s) => s.reviveKey);
  const removeKey = useGeminiKeyStore((s) => s.removeKey);
  const clearAll = useGeminiKeyStore((s) => s.clearAll);

  const [open, setOpen] = React.useState(false);
  const [label, setLabel] = React.useState('');
  const [apiKey, setApiKey] = React.useState('');
  const [checking, setChecking] = React.useState(false);
  /** Which provider the page and the add dialog are pointed at. */
  const [provider, setProvider] = React.useState<string>('gemini');
  const [probe, setProbe] = React.useState<Record<string, 'checking' | 'ok' | 'fail' | 'dead'>>({});
  const [error, setError] = React.useState<string | null>(null);

  // Only the selected provider's keys are listed; the counts in the picker
  // above show what else exists.
  const shown = keys.filter((k) => (k.provider ?? 'gemini') === provider);
  const live = shown.filter((k) => !k.exhausted);
  const dead = shown.filter((k) => k.exhausted);
  const totalCalls = keys.reduce((n, k) => n + k.calls, 0);

  const verifyAndSave = async () => {
    setChecking(true);
    setError(null);
    const res = await verifyAIKey(provider, apiKey);
    setChecking(false);
    if (res.ok) {
      useGeminiKeyStore.getState().addKey(label, apiKey, provider);
      setLabel('');
      setApiKey('');
      setOpen(false);
      return;
    }
    setError(res.error ?? 'Could not verify this key.');
  };

  const testExisting = async (k: GeminiKey) => {
    setProbe((p) => ({ ...p, [k.id]: 'checking' }));
    const res = await verifyAIKey(k.provider ?? 'gemini', k.apiKey);
    if (res.ok) {
      setProbe((p) => ({ ...p, [k.id]: 'ok' }));
      if (k.exhausted) reviveKey(k.id);
    } else if (res.exhausted) {
      setProbe((p) => ({ ...p, [k.id]: 'dead' }));
      markExhausted(k.id, res.error ?? 'quota exhausted');
    } else {
      setProbe((p) => ({ ...p, [k.id]: 'fail' }));
    }
  };

  return (
    <PageBody>
      <PageHeader
        eyebrow="AI Assist"
        eyebrowIcon={<Sparkles className="h-3.5 w-3.5" />}
        title="AI keys"
        description="NexWork talks to your chosen AI provider, and rotates to your next key the moment one runs out of quota. Add several up front so you never stop mid-task."
        actions={
          <>
            <a
              href={getProvider(provider).keyUrl || GEMINI_KEY_URL}
              target="_blank"
              rel="noreferrer noopener"
              className="inline-flex h-10 items-center gap-2 rounded-xl border border-white/10 bg-surface px-4 text-sm font-medium text-ink-800 shadow-soft transition hover:bg-surface-soft"
            >
              Get a key
              <ExternalLink className="h-4 w-4" />
            </a>
            <Button leftIcon={<Plus className="h-4 w-4" />} onClick={() => setOpen(true)}>
              Add key
            </Button>
          </>
        }
      />

      {/* provider picker */}
      <div className="mb-4 flex flex-wrap items-center gap-2">
        {PROVIDER_ORDER.map((pid) => {
          const def = PROVIDERS[pid];
          if (!def) return null;
          const count = keys.filter((k) => (k.provider ?? 'gemini') === pid).length;
          const on = provider === pid;
          return (
            <button
              key={pid}
              type="button"
              onClick={() => setProvider(pid)}
              aria-pressed={on}
              className={cn(
                'inline-flex h-8 items-center gap-2 border px-3 text-xs font-medium transition',
                on
                  ? 'border-white/[0.18] bg-white/[0.12] text-ink-100'
                  : 'border-white/[0.08] text-ink-500 hover:bg-white/[0.05] hover:text-ink-200',
              )}
            >
              <span>{def.label}</span>
              <span className="text-ink-600">{count}</span>
            </button>
          );
        })}
      </div>

      {/* free-tier guarantee */}
      <div className="mb-4 flex items-start gap-3 rounded-xl2 border border-white/[0.12] bg-white/[0.10] p-4">
        <Zap className="mt-0.5 h-5 w-5 shrink-0 text-ink-500" />
        <div className="text-sm text-ink-500">
          <p className="font-semibold">Free tier is enforced in code, not just in the UI.</p>
          <p className="mt-1 leading-relaxed text-ink-500">
            Requests are restricted to{' '}
            {FREE_GEMINI_MODELS.map((m) => (
              <code key={m} className="mx-0.5 rounded bg-night-800 px-1 font-mono text-xs text-ink-700">
                {m}
              </code>
            ))}
            . A paid model cannot be selected, and keys live in this browser&apos;s localStorage only
            — never in exports, never on a server.
          </p>
        </div>
      </div>

      <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          { label: 'Keys added', value: keys.length },
          { label: 'Usable now', value: live.length },
          { label: 'Out of quota', value: dead.length },
          { label: 'Requests made', value: totalCalls },
        ].map((s) => (
          <div key={s.label} className="card px-4 py-3">
            <div className="text-xl font-bold text-ink-900">{s.value}</div>
            <div className="text-[11px] uppercase tracking-wider text-ink-500">{s.label}</div>
          </div>
        ))}
      </div>

      {keys.length === 0 ? (
        <Empty
          title="No Gemini keys yet"
          description="Create a free key in Google AI Studio, paste it here, and the assistant sidebar comes alive."
          icon={<KeyRound className="h-7 w-7" />}
          action={<Button onClick={() => setOpen(true)}>Add your first key</Button>}
        />
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {keys.map((k) => {
            const state = probe[k.id];
            return (
              <Panel
                key={k.id}
                title={
                  <span className="flex flex-wrap items-center gap-2">
                    <KeyRound className="h-4 w-4 text-ink-600" />
                    {k.label}
                    {k.id === activeKeyId && !k.exhausted ? (
                      <Badge variant="brand" size="sm">
                        in use
                      </Badge>
                    ) : null}
                    {k.exhausted ? (
                      <Badge variant="danger" size="sm">
                        out of quota
                      </Badge>
                    ) : null}
                  </span>
                }
                actions={
                  <>
                    {!k.exhausted && k.id !== activeKeyId ? (
                      <Button size="sm" variant="ghost" onClick={() => setActiveKey(k.id)}>
                        Use this
                      </Button>
                    ) : null}
                    <button
                      type="button"
                      className="btn-icon btn-icon-sm text-ink-600 transition hover:bg-night-800 hover:text-ink-700"
                      onClick={() => void testExisting(k)}
                      title="Test this key"
                      aria-label={`Test ${k.label}`}
                    >
                      <RefreshCw
                        className={cn('h-4 w-4', state === 'checking' && 'animate-spin')}
                      />
                    </button>
                    <button
                      type="button"
                      className="btn-icon btn-icon-sm text-ink-600 transition hover:bg-rose-500/[0.12] hover:text-rose-300"
                      onClick={() => removeKey(k.id)}
                      aria-label={`Remove ${k.label}`}
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </>
                }
              >
                <dl className="space-y-2 text-sm">
                  <div className="flex justify-between gap-3">
                    <dt className="text-ink-500">Key</dt>
                    <dd className="font-mono text-xs text-ink-800">
                      {k.apiKey.slice(0, 8)}…{k.apiKey.slice(-4)}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-3">
                    <dt className="text-ink-500">Requests</dt>
                    <dd className="text-ink-900">{k.calls}</dd>
                  </div>
                  <div className="flex justify-between gap-3">
                    <dt className="text-ink-500">Added</dt>
                    <dd className="text-ink-900">{formatRelative(k.createdAt)}</dd>
                  </div>
                  {k.lastUsedAt ? (
                    <div className="flex justify-between gap-3">
                      <dt className="text-ink-500">Last used</dt>
                      <dd className="text-ink-900">{formatRelative(k.lastUsedAt)}</dd>
                    </div>
                  ) : null}
                </dl>

                {state && state !== 'checking' ? (
                  <p
                    className={cn(
                      'mt-3 flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs',
                      state === 'ok' && 'bg-white/[0.10] text-ink-500',
                      state === 'fail' && 'bg-rose-500/[0.12] text-rose-300',
                      state === 'dead' && 'bg-white/[0.08] text-ink-700',
                    )}
                  >
                    {state === 'ok' ? <Check className="h-3.5 w-3.5" /> : null}
                    {state === 'ok'
                      ? 'Key works — free quota available.'
                      : state === 'dead'
                        ? 'Key is valid but out of free quota. Rotated automatically.'
                        : 'Key rejected. Check it was copied in full.'}
                  </p>
                ) : null}

                {k.exhausted ? (
                  <div className="mt-3">
                    <Button size="sm" variant="secondary" onClick={() => reviveKey(k.id)}>
                      Mark usable again
                    </Button>
                    {k.lastError ? (
                      <p className="mt-2 break-words text-[11px] text-ink-500">{k.lastError}</p>
                    ) : null}
                  </div>
                ) : null}
              </Panel>
            );
          })}
        </div>
      )}

      {keys.length > 0 ? (
        <div className="mt-4 flex justify-end">
          <Button variant="ghost" size="sm" onClick={clearAll}>
            Remove all keys
          </Button>
        </div>
      ) : null}

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="Add a Gemini API key"
        description="Verified against the free tier before it is saved."
      >
        <div className="space-y-4">
          <Input
            label="Label"
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="Personal · Work · Backup"
            hint="So you know which key to rotate in."
          />
          <Input
            label="API key"
            type="password"
            value={apiKey}
            onChange={(e) => {
              setApiKey(e.target.value);
              setError(null);
            }}
            placeholder="AIza…"
          />
          {error ? (
            <p className="rounded-lg bg-rose-500/[0.12] px-3 py-2 text-xs text-rose-300">{error}</p>
          ) : null}
          <p className="text-xs text-ink-500">
            Checking sends a 4-token request. That is effectively free and confirms the key works
            before you rely on it.
          </p>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button onClick={() => void verifyAndSave()} loading={checking} disabled={!apiKey.trim()}>
              Verify &amp; save
            </Button>
          </div>
        </div>
      </Modal>
    </PageBody>
  );
};
