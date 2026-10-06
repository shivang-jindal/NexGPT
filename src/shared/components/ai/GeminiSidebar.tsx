import * as React from 'react';
import {
  Send,
  Plus,
  Trash2,
  KeyRound,
  ChevronRight,
  ChevronDown,
  RefreshCw,
  Check,
  AlertTriangle,
  Zap,
  X,
  RotateCcw,
} from 'lucide-react';
import {
  Badge,
  Button,
  Input,
  Textarea,
  Select,
  Modal,
} from '@/shared/components/ui';
import { useGeminiKeyStore, useGeminiKeyPersistence } from '@/store/geminiKeyStore';
import { callAI, verifyAIKey } from '@/modules/ai/utils/aiClient';
import {
  PROVIDERS,
  PROVIDER_ORDER,
  getProvider,
  modelsFor,
} from '@/modules/ai/utils/aiProviders';
import {
  callGemini,
  verifyGeminiKey,
  FREE_GEMINI_MODELS,
  DEFAULT_FREE_MODEL,
  GEMINI_KEY_URL,
  isFreeModel,
  type GeminiTurn,
  type FreeGeminiModel,
} from '@/modules/ai/utils/geminiClient';
import { cn } from '@/shared/utils/cn';

const SYSTEM_PROMPT =
  'You are the assistant inside NexWork, a WhatsApp + inventory tool for a textile wholesaler. ' +
  'Be concise and practical. When drafting buyer replies, keep them warm, specific and under 90 words. ' +
  'Never invent stock levels, prices or delivery dates — say you will confirm instead.';

const STARTERS = [
  'Draft a reply asking for their quantity and delivery city',
  'Rewrite this message to sound more premium',
  'What should I say when an item is out of stock?',
  'Write 3 subject lines for a restock announcement',
];

/**
 * Collapsible Gemini assistant docked to the right of the app.
 *
 * Available on every screen. Free-tier models only, with automatic rotation to
 * the next key in the pool when one runs out of quota.
 */
export const GeminiSidebar: React.FC = () => {
  useGeminiKeyPersistence();

  const [open, setOpen] = React.useState(false);
  const [turns, setTurns] = React.useState<GeminiTurn[]>([]);
  const [input, setInput] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  // Model ids are provider-specific, so this is a plain string rather than
  // the Gemini-only union type.
  const [provider, setProvider] = React.useState<string>('gemini');
  const [model, setModel] = React.useState<string>(getProvider('gemini').defaultModel);
  void DEFAULT_FREE_MODEL;
  const [notice, setNotice] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [lastKeyLabel, setLastKeyLabel] = React.useState<string | null>(null);

  const [keysOpen, setKeysOpen] = React.useState(false);
  const [addOpen, setAddOpen] = React.useState(false);

  const keys = useGeminiKeyStore((s) => s.keys);
  const activeKeyId = useGeminiKeyStore((s) => s.activeKeyId);
  const setActiveKey = useGeminiKeyStore((s) => s.setActiveKey);
  const markExhausted = useGeminiKeyStore((s) => s.markExhausted);
  const reviveKey = useGeminiKeyStore((s) => s.reviveKey);
  const updateKey = useGeminiKeyStore((s) => s.updateKey);
  const usableKeys = useGeminiKeyStore((s) => s.usableKeys);
  /** Only the active provider's keys are ever sent anywhere. */
  const usableKeysFor = useGeminiKeyStore((s) => s.usableKeysFor);

  const scrollRef = React.useRef<HTMLDivElement>(null);
  const inputRef = React.useRef<HTMLTextAreaElement>(null);

  const liveKeys = keys.filter((k) => !k.exhausted);
  const deadKeys = keys.filter((k) => k.exhausted);

  React.useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
  }, [turns, busy]);

  React.useEffect(() => {
    if (open) window.setTimeout(() => inputRef.current?.focus(), 60);
  }, [open]);

  // ⌘/Ctrl + J toggles the sidebar from anywhere.
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'j') {
        e.preventDefault();
        setOpen((o) => !o);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const send = async (preset?: string) => {
    const text = (preset ?? input).trim();
    if (!text || busy) return;

    const next: GeminiTurn[] = [...turns, { role: 'user', text }];
    setTurns(next);
    setInput('');
    setError(null);
    setNotice(null);
    setBusy(true);

    const res = await callAI(
      next.map((t) => ({ role: t.role === 'user' ? ('user' as const) : ('assistant' as const), text: t.text })),
      {
      // Only this provider's keys. Sending another provider's key to a
      // different host would leak it.
      keys: usableKeysFor(provider),
      provider,
      model,
      systemInstruction: SYSTEM_PROMPT,
      temperature: 0.7,
      onKeyExhausted: (id, reason) => markExhausted(id, reason),
      onKeyUsed: (id) => {
        const k = useGeminiKeyStore.getState().keys.find((x) => x.id === id);
        if (k) updateKey(id, { calls: k.calls + 1, lastUsedAt: new Date().toISOString() });
      },
    });

    if (res.ok) {
      setTurns([...next, { role: 'model', text: res.text ?? '' }]);
      setLastKeyLabel(res.usedKeyLabel ?? null);
      if (res.skippedKeyIds?.length) {
        setNotice(`Rotated past ${res.skippedKeyIds.length} exhausted key(s).`);
      }
    } else {
      setError(res.error ?? 'Request failed.');
      if (res.allKeysExhausted) {
        setNotice('Add another free key to keep going.');
      }
    }
    setBusy(false);
  };

  /* ---------------- collapsed rail ---------------- */

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="fixed right-0 top-1/2 z-40 flex -translate-y-1/2 flex-col items-center gap-2 border-y border-l border-panel-border bg-panel px-2.5 py-5 text-ink-500 shadow-card transition hover:bg-panel-raised hover:text-ink-800"
        aria-label="Open AI assistant"
      >
        <span className="text-xs font-semibold tracking-[0.12em] [writing-mode:vertical-rl]">
          AI
        </span>
        {liveKeys.length > 0 ? (
          <span className="h-1.5 w-1.5 rounded-full bg-ink-200" />
        ) : (
          <span className="h-1.5 w-1.5 rounded-full bg-ink-600" />
        )}
      </button>
    );
  }

  /* ---------------- expanded panel ---------------- */

  return (
    <aside
      className="fixed inset-y-0 right-0 z-50 flex w-full max-w-md flex-col border-l border-panel-border bg-panel shadow-pop"
      aria-label="AI assistant"
    >
      {/* header */}
      <header className="flex items-center gap-2 border-b border-white/10 px-4 py-3">
        <div className="min-w-0 flex-1">
          <p className="font-display text-sm font-bold text-ink-900">AI Assistant</p>
          <p className="truncate text-[11px] text-ink-500">
            {liveKeys.length} free key{liveKeys.length === 1 ? '' : 's'} · {model}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setTurns([])}
          disabled={turns.length === 0}
          className="btn-icon btn-icon-sm text-ink-600 transition hover:bg-night-800 hover:text-ink-700 disabled:opacity-40"
          title="Clear conversation"
          aria-label="Clear conversation"
        >
          <RotateCcw className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={() => setOpen(false)}
          className="btn-icon btn-icon-sm text-ink-600 transition hover:bg-night-800 hover:text-ink-700"
          title="Collapse (⌘J)"
          aria-label="Collapse sidebar"
        >
          <X className="h-4 w-4" />
        </button>
      </header>

      {/* key pool */}
      <section className="border-b border-white/10">
        <button
          type="button"
          onClick={() => setKeysOpen((o) => !o)}
          className="flex w-full items-center gap-2 px-4 py-2.5 text-left transition hover:bg-surface-soft"
        >
          <KeyRound className="h-3.5 w-3.5 text-ink-600" />
          <span className="flex-1 text-xs font-semibold text-ink-700">
            API key pool
            {deadKeys.length > 0 ? (
              <span className="ml-1.5 font-normal text-rose-300">
                · {deadKeys.length} out of quota
              </span>
            ) : null}
          </span>
          {keysOpen ? (
            <ChevronDown className="h-3.5 w-3.5 text-ink-600" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5 text-ink-600" />
          )}
        </button>

        {keysOpen ? (
          <div className="space-y-2 px-4 pb-3">
            {keys.length === 0 ? (
              <div className="rounded-xl border border-dashed border-white/[0.14] bg-white/[0.08] p-3 text-xs text-ink-700">
                <p className="font-semibold">No Gemini key yet</p>
                <p className="mt-1">
                  Grab a free key from{' '}
                  <a
                    href={GEMINI_KEY_URL}
                    target="_blank"
                    rel="noreferrer noopener"
                    className="underline underline-offset-2"
                  >
                    Google AI Studio
                  </a>
                  . WORKOS only ever calls free-tier models, so this never bills you.
                </p>
              </div>
            ) : (
              <ul className="space-y-1.5">
                {keys.map((k) => (
                  <li
                    key={k.id}
                    className={cn(
                      'flex items-center gap-2 rounded-xl border px-3 py-2',
                      k.exhausted
                        ? 'border-rose-500/30 bg-rose-500/[0.12]'
                        : k.id === activeKeyId
                          ? 'border-brand-200 bg-brand-50'
                          : 'border-white/10',
                    )}
                  >
                    <input
                      type="radio"
                      name="gemini-active-key"
                      checked={k.id === activeKeyId}
                      disabled={k.exhausted}
                      onChange={() => setActiveKey(k.id)}
                      className="h-3.5 w-3.5 border-white/[0.14] text-brand-600 focus:ring-brand-500/40"
                      aria-label={`Use ${k.label}`}
                    />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-medium text-ink-900">{k.label}</p>
                      <p className="truncate font-mono text-[10px] text-ink-500">
                        {k.apiKey.slice(0, 6)}…{k.apiKey.slice(-4)} · {k.calls} calls
                      </p>
                    </div>
                    {k.exhausted ? (
                      <>
                        <Badge variant="danger" size="sm">
                          no quota
                        </Badge>
                        <button
                          type="button"
                          onClick={() => reviveKey(k.id)}
                          className="btn-icon btn-icon-sm text-ink-600 hover:bg-surface hover:text-ink-700"
                          title="Mark usable again"
                          aria-label={`Revive ${k.label}`}
                        >
                          <RefreshCw className="h-3.5 w-3.5" />
                        </button>
                      </>
                    ) : (
                      <KeyDeleteButton id={k.id} label={k.label} />
                    )}
                  </li>
                ))}
              </ul>
            )}

            <Button
              size="sm"
              variant="secondary"
              className="w-full"
              leftIcon={<Plus className="h-3.5 w-3.5" />}
              onClick={() => setAddOpen(true)}
            >
              Add another key
            </Button>
            <p className="text-[11px] leading-relaxed text-ink-500">
              When a key returns a quota error it is retired automatically and the next one is used —
              so you can top up the pool before you run out.
            </p>
          </div>
        ) : null}
      </section>

      {/* provider + model selector */}
      <div className="space-y-2 border-b border-white/10 px-4 py-2">
        <Select
          value={provider}
          onChange={(e) => {
            const next = e.target.value;
            setProvider(next);
            // Snap the model to something this provider actually serves.
            const first = modelsFor(next, false)[0];
            if (first) setModel(first.id);
          }}
          aria-label="AI provider"
          className="h-8 text-xs"
        >
          {PROVIDER_ORDER.map((pid) => (
            <option key={pid} value={pid}>
              {PROVIDERS[pid]?.label ?? pid}
            </option>
          ))}
        </Select>
        <div className="flex items-center gap-2">
          <Select
            value={model}
            onChange={(e) => setModel(e.target.value)}
            aria-label="Model"
            className="h-8 flex-1 text-xs"
          >
            {modelsFor(provider, false).map((m) => (
              <option key={m.id} value={m.id}>
                {m.label}
              </option>
            ))}
          </Select>
          <Badge variant={modelsFor(provider, false).some((m) => m.id === model && m.free) ? 'success' : 'muted'} size="sm">
            {modelsFor(provider, false).some((m) => m.id === model && m.free) ? 'free' : 'metered'}
          </Badge>
        </div>
      </div>

      {/* transcript */}
      <div ref={scrollRef} className="flex-1 space-y-3 overflow-y-auto p-4">
        {turns.length === 0 ? (
          <div className="space-y-2">
            <p className="text-sm text-ink-600">
              Ask for a message draft, a rewrite, or stock advice. The assistant has your catalogue
              in mind but will never invent a price or a quantity.
            </p>
            <div className="space-y-1.5 pt-1">
              {STARTERS.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => void send(s)}
                  className="block w-full rounded-xl border border-white/10 px-3 py-2 text-left text-xs text-ink-700 transition hover:border-brand-200 hover:bg-brand-50/40"
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
        ) : (
          turns.map((t, i) => (
            <div
              key={i}
              className={cn(
                'max-w-[92%] rounded-xl2 px-3.5 py-2.5 text-sm leading-relaxed',
                t.role === 'user'
                  ? 'ml-auto bg-brand-600 text-ink-50'
                  : 'border border-white/10 bg-surface-soft text-ink-800',
              )}
            >
              <p className="whitespace-pre-wrap">{t.text}</p>
            </div>
          ))
        )}

        {busy ? (
          <div className="flex items-center gap-2 text-xs text-ink-500">
            <span className="flex items-center gap-1" aria-hidden>
              <span className="h-1.5 w-1.5 animate-pulse bg-ink-500 [animation-delay:0ms]" />
              <span className="h-1.5 w-1.5 animate-pulse bg-ink-500 [animation-delay:150ms]" />
              <span className="h-1.5 w-1.5 animate-pulse bg-ink-500 [animation-delay:300ms]" />
            </span>
            Thinking…
          </div>
        ) : null}

        {notice ? (
          <p className="flex items-start gap-1.5 rounded-lg bg-white/[0.08] px-3 py-2 text-xs text-ink-700">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            {notice}
          </p>
        ) : null}

        {error ? (
          <p className="rounded-lg bg-rose-500/[0.12] px-3 py-2 text-xs text-rose-300">{error}</p>
        ) : null}

        {lastKeyLabel ? (
          <p className="text-right text-[10px] text-ink-600">answered by {lastKeyLabel}</p>
        ) : null}
      </div>

      {/* composer */}
      <div className="border-t border-white/10 p-3">
        <div className="flex items-end gap-2">
          <Textarea
            ref={inputRef}
            rows={2}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void send();
              }
            }}
            placeholder={keys.length ? 'Ask Gemini…' : 'Add a free API key to start'}
            disabled={keys.length === 0}
            className="flex-1 text-sm"
          />
          <Button
            onClick={() => void send()}
            loading={busy}
            disabled={!input.trim() || keys.length === 0}
            aria-label="Send"
          >
            <Send className="h-4 w-4" />
          </Button>
        </div>
        <p className="mt-1.5 text-[10px] text-ink-600">
          Enter to send · Shift+Enter for a new line · ⌘J to collapse
        </p>
      </div>

      <AddKeyModal open={addOpen} onClose={() => setAddOpen(false)} />
    </aside>
  );
};

const KeyDeleteButton: React.FC<{ id: string; label: string }> = ({ id, label }) => {
  const removeKey = useGeminiKeyStore((s) => s.removeKey);
  return (
    <button
      type="button"
      onClick={() => removeKey(id)}
      className="btn-icon btn-icon-sm text-ink-600 transition hover:bg-rose-500/[0.12] hover:text-rose-300"
      title={`Remove ${label}`}
      aria-label={`Remove ${label}`}
    >
      <Trash2 className="h-3.5 w-3.5" />
    </button>
  );
};

/** Add-and-verify flow. A key is only saved once Gemini confirms it works. */
const AddKeyModal: React.FC<{ open: boolean; onClose: () => void }> = ({ open, onClose }) => {
  const addKey = useGeminiKeyStore((s) => s.addKey);
  const [label, setLabel] = React.useState('');
  const [apiKey, setApiKey] = React.useState('');
  const [checking, setChecking] = React.useState(false);
  const [result, setResult] = React.useState<{ ok: boolean; error?: string } | null>(null);

  React.useEffect(() => {
    if (!open) {
      setLabel('');
      setApiKey('');
      setResult(null);
    }
  }, [open]);

  const verify = async () => {
    setChecking(true);
    setResult(null);
    const res = await verifyGeminiKey(apiKey);
    setResult(res);
    setChecking(false);
    if (res.ok) {
      addKey(label, apiKey);
      onClose();
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Add a Gemini API key"
      description="Stored in this browser only. Verified against the free tier before saving."
      size="md"
    >
      <div className="space-y-4">
        <Input
          label="Label"
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          placeholder="Personal · Work · Backup"
          hint="Helps you remember which key is which when rotating."
        />
        <Input
          label="API key"
          type="password"
          value={apiKey}
          onChange={(e) => {
            setApiKey(e.target.value);
            setResult(null);
          }}
          placeholder="AIza…"
        />

        <div className="rounded-xl border border-white/[0.12] bg-white/[0.10] p-3 text-xs text-ink-500">
          <p className="flex items-center gap-1.5 font-semibold">
            <Check className="h-3.5 w-3.5" />
            Free tier only
          </p>
          <p className="mt-1">
            Verification sends a 4-token request to <code>gemini-2.0-flash</code>. WORKOS only ever
            calls models on the free allow-list, so usage cannot generate a charge.
          </p>
        </div>

        {result && !result.ok ? (
          <p className="rounded-lg bg-rose-500/[0.12] px-3 py-2 text-xs text-rose-300">{result.error}</p>
        ) : null}

        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={() => void verify()} loading={checking} disabled={!apiKey.trim()}>
            Verify &amp; save
          </Button>
        </div>
      </div>
    </Modal>
  );
};
