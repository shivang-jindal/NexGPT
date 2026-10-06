import * as React from 'react';
import { Sparkles, Plus, Trash2, Send, MessageSquarePlus, KeyRound } from 'lucide-react';
import { useGeminiKeyStore, useGeminiKeyPersistence } from '@/store/geminiKeyStore';
import {
  callGemini,
  DEFAULT_FREE_MODEL,
  FREE_GEMINI_MODELS,
  type GeminiTurn,
  type FreeGeminiModel,
} from '@/modules/ai/utils/geminiClient';
import { Badge, Button, Input, Modal, Select, Textarea, Empty } from '@/shared/components/ui';
import { PageBody, PageHeader, Panel } from '@/shared/components/layout/Page';
import { formatRelative } from '@/shared/utils/date';
import { useChatStore } from '@/store/chatStore';

/** Domain guidance so drafts stay useful for a textile wholesaler. */
const SYSTEM_PROMPT =
  'You are the assistant inside NexWork, a WhatsApp + inventory tool for a textile wholesaler. ' +
  'Be concise and practical. When drafting buyer replies, keep them warm, specific and under 90 words. ' +
  'Never invent stock levels, prices or delivery dates — say you will confirm instead.';

const PRESETS: Array<{ label: string; prompt: string }> = [
  {
    label: 'New stock announcement',
    prompt:
      'Write a short WhatsApp message announcing {{item}} is back in stock ({{qty}} available at ₹{{price}}) for a wholesale buyer named {{name}}. Friendly, one question at the end.',
  },
  {
    label: 'Out of stock reply',
    prompt:
      'Write a polite WhatsApp reply for {{name}} asking about {{item}}, which is out of stock. Offer to notify them when it returns. Do not invent a restock date.',
  },
  {
    label: 'Rewrite a campaign',
    prompt:
      'Rewrite this campaign message into 3 variants with different tones (formal, friendly, urgent). Keep every {{variable}} intact: {{message}}',
  },
];

interface ChatSession {
  id: string;
  title: string;
  turns: GeminiTurn[];
  createdAt: string;
  updatedAt: string;
  model: FreeGeminiModel;
}

/** Full-page workspace. The docked sidebar is the quick-access equivalent. */
export const AIChatsPage: React.FC = () => {
  useGeminiKeyPersistence();

  const sessions = useChatStore((s) => s.sessions);
  const activeId = useChatStore((s) => s.activeId);
  const create = useChatStore((s) => s.createSession);
  const remove = useChatStore((s) => s.removeSession);
  const setActive = useChatStore((s) => s.setActive);
  const appendTurn = useChatStore((s) => s.appendTurn);
  const setModel = useChatStore((s) => s.setModel);
  const clear = useChatStore((s) => s.clearTurns);

  const [input, setInput] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);
  const [newOpen, setNewOpen] = React.useState(false);
  const [newTitle, setNewTitle] = React.useState('');

  const keys = useGeminiKeyStore((s) => s.keys);
  const usableKeys = useGeminiKeyStore((s) => s.usableKeys);
  const markExhausted = useGeminiKeyStore((s) => s.markExhausted);
  const updateKey = useGeminiKeyStore((s) => s.updateKey);

  const liveKeys = keys.filter((k) => !k.exhausted);
  const active = sessions.find((s) => s.id === activeId) ?? sessions[0];

  // Create a first session so the workspace is never empty on arrival.
  React.useEffect(() => {
    if (sessions.length === 0) create('First session');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const send = async (preset?: string) => {
    const text = (preset ?? input).trim();
    if (!text || busy || !active) return;

    const next: GeminiTurn[] = [...active.turns, { role: 'user', text }];
    appendTurn(active.id, { role: 'user', text });
    setInput('');
    setError(null);
    setNotice(null);
    setBusy(true);

    const res = await callGemini(next, {
      keys: usableKeys(),
      model: active.model,
      systemInstruction: SYSTEM_PROMPT,
      onKeyExhausted: (id, reason) => markExhausted(id, reason),
      onKeyUsed: (id) => {
        const k = useGeminiKeyStore.getState().keys.find((x) => x.id === id);
        if (k) updateKey(id, { calls: k.calls + 1, lastUsedAt: new Date().toISOString() });
      },
    });

    if (res.ok) {
      appendTurn(active.id, { role: 'model', text: res.text ?? '' });
      if (res.skippedKeyIds?.length) {
        setNotice(`Rotated past ${res.skippedKeyIds.length} exhausted key(s).`);
      }
    } else {
      setError(res.error ?? 'Request failed.');
    }
    setBusy(false);
  };

  return (
    <PageBody>
      <PageHeader
        eyebrow="AI Assist"
        eyebrowIcon={<Sparkles className="h-3.5 w-3.5" />}
        title="Chats"
        description="A full-page workspace for longer drafting sessions. The docked Gemini sidebar is the quicker way in."
        actions={
          <Button leftIcon={<Plus className="h-4 w-4" />} onClick={() => setNewOpen(true)}>
            New session
          </Button>
        }
      />

      {liveKeys.length === 0 ? (
        <Empty
          title="No usable Gemini key"
          description="Add a free API key to start drafting. Keys rotate automatically when one runs out of quota."
          icon={<KeyRound className="h-7 w-7" />}
          action={<Button onClick={() => (window.location.hash = '#/ai/providers')}>Add a key</Button>}
        />
      ) : (
        <div className="grid gap-4 lg:grid-cols-[240px_1fr]">
          <Panel
            title="Sessions"
            actions={
              <Badge variant="success" size="sm">
                {liveKeys.length} key{liveKeys.length === 1 ? '' : 's'}
              </Badge>
            }
            bodyClassName="p-2"
          >
            {sessions.length === 0 ? (
              <p className="px-3 py-4 text-sm text-ink-500">No sessions yet.</p>
            ) : (
              <ul className="space-y-0.5">
                {sessions.map((s) => (
                  <li key={s.id}>
                    <div
                      className={
                        'group flex items-center gap-2 rounded-lg px-3 py-2 transition ' +
                        (s.id === active?.id ? 'bg-brand-50 text-brand-700' : 'hover:bg-night-800')
                      }
                    >
                      <button
                        type="button"
                        className="min-w-0 flex-1 text-left"
                        onClick={() => setActive(s.id)}
                      >
                        <span className="block truncate text-sm font-medium">{s.title}</span>
                        <span className="block truncate text-[11px] text-ink-500">
                          {s.turns.length} message{s.turns.length === 1 ? '' : 's'} ·{' '}
                          {formatRelative(s.updatedAt)}
                        </span>
                      </button>
                      <button
                        type="button"
                        className="opacity-0 transition group-hover:opacity-100"
                        onClick={() => remove(s.id)}
                        aria-label={`Delete ${s.title}`}
                      >
                        <Trash2 className="h-3.5 w-3.5 text-ink-600 hover:text-rose-300" />
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          <Panel
            title={active?.title ?? 'No session'}
            description={active ? `${active.turns.length} messages · ${active.model}` : undefined}
            actions={
              <>
                <Select
                  value={active?.model ?? DEFAULT_FREE_MODEL}
                  onChange={(e) => active && setModel(active.id, e.target.value as FreeGeminiModel)}
                  className="h-8 w-auto text-xs"
                >
                  {FREE_GEMINI_MODELS.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </Select>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => active && clear(active.id)}
                  disabled={!active || active.turns.length === 0}
                >
                  Clear
                </Button>
              </>
            }
          >
            <div className="max-h-[440px] space-y-3 overflow-y-auto">
              {active?.turns.length === 0 ? (
                <div className="space-y-2">
                  <p className="text-sm text-ink-500">Start from a template:</p>
                  {PRESETS.map((p) => (
                    <button
                      key={p.label}
                      type="button"
                      className="block w-full rounded-xl border border-white/10 px-4 py-3 text-left text-sm text-ink-700 transition hover:border-brand-200 hover:bg-brand-50/40"
                      onClick={() => void send(p.prompt)}
                    >
                      <MessageSquarePlus className="mr-1.5 inline h-4 w-4 text-brand-600" />
                      {p.label}
                    </button>
                  ))}
                </div>
              ) : (
                active?.turns.map((t, i) => (
                  <div
                    key={i}
                    className={
                      'max-w-[85%] rounded-xl2 px-4 py-2.5 text-sm leading-relaxed ' +
                      (t.role === 'user'
                        ? 'ml-auto bg-brand-600 text-ink-50'
                        : 'border border-white/10 bg-surface-soft text-ink-800')
                    }
                  >
                    <p className="whitespace-pre-wrap">{t.text}</p>
                  </div>
                ))
              )}
              {busy ? (
                <p className="flex items-center gap-2 text-sm text-ink-500">
                  <Sparkles className="h-4 w-4 animate-pulse" />
                  Thinking…
                </p>
              ) : null}
              {notice ? (
                <p className="rounded-lg bg-white/[0.08] px-3 py-2 text-xs text-ink-700">{notice}</p>
              ) : null}
              {error ? (
                <p className="rounded-lg bg-rose-500/[0.12] px-3 py-2 text-xs text-rose-300">{error}</p>
              ) : null}
            </div>

            <div className="mt-4 flex items-end gap-2">
              <Textarea
                rows={3}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) void send();
                }}
                placeholder="Ask for a message draft…  (⌘/Ctrl + Enter to send)"
                className="flex-1"
              />
              <Button onClick={() => void send()} loading={busy} disabled={!input.trim()}>
                <Send className="h-4 w-4" />
              </Button>
            </div>
          </Panel>
        </div>
      )}

      <Modal open={newOpen} onClose={() => setNewOpen(false)} title="New session">
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            create(newTitle.trim() || 'Untitled session');
            setNewTitle('');
            setNewOpen(false);
          }}
        >
          <Input
            label="Title"
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            placeholder="Lehenga restock replies"
            autoFocus
          />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setNewOpen(false)}>
              Cancel
            </Button>
            <Button type="submit">Create</Button>
          </div>
        </form>
      </Modal>
    </PageBody>
  );
};
