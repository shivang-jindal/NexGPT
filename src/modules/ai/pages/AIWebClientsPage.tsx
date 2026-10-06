import * as React from 'react';
import { Globe, ExternalLink, Copy, Check } from 'lucide-react';
import { useWorkOSWholesalerStore } from '@/store/workosStore';
import { Badge, Button, Empty } from '@/shared/components/ui';
import { PageBody, PageHeader, Panel } from '@/shared/components/layout/Page';
import { SUPPORTED_AI_WEB_URLS } from '@/shared/constants';

interface WebClient {
  id: string;
  name: string;
  url: string;
  blurb: string;
  requiresAuth: boolean;
  notes: string[];
}

/**
 * Catalogue of browser-based AI clients.
 *
 * These open in the user's own browser so their existing session/cookies apply.
 * A desktop build can host the same URLs inside a Tauri WebView.
 */
const WEB_CLIENTS: WebClient[] = [
  {
    id: 'gemini',
    name: 'Google Gemini',
    url: SUPPORTED_AI_WEB_URLS.GEMINI,
    blurb: 'Free tier, generous context. Good generalist for message framing.',
    requiresAuth: true,
    notes: [
      'Sign in once in your browser; NexWork does not store credentials.',
      'Paste extracted context to draft replies.',
    ],
  },
  {
    id: 'chatgpt',
    name: 'ChatGPT',
    url: SUPPORTED_AI_WEB_URLS.CHATGPT,
    blurb: 'Strong instruction following for bulk message variants.',
    requiresAuth: true,
    notes: [
      'Use for rewriting one message into several tones.',
      'Free tier is fine for short campaign copy.',
    ],
  },
  {
    id: 'aistudio',
    name: 'Google AI Studio',
    url: 'https://aistudio.google.com/',
    blurb: 'Direct access to Gemini models with an API-key console.',
    requiresAuth: true,
    notes: ['Best route for getting an API key for the Providers page.'],
  },
  {
    id: 'openrouter',
    name: 'OpenRouter',
    url: 'https://openrouter.ai/',
    blurb: 'One key, many free and paid models.',
    requiresAuth: true,
    notes: ['Filter by "free" in the model list to stay on free tiers.'],
  },
  {
    id: 'ollama',
    name: 'Ollama',
    url: 'http://localhost:11434',
    blurb: 'Fully local models. Nothing leaves the machine.',
    requiresAuth: false,
    notes: ['Run `ollama serve` then `ollama pull llama3.1`.'],
  },
];

export const AIWebClientsPage: React.FC = () => {
  const { upsertAiProvider, aiProviders } = useWorkOSWholesalerStore();
  const [copied, setCopied] = React.useState<string | null>(null);

  const copy = async (id: string, url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(id);
      window.setTimeout(() => setCopied(null), 1600);
    } catch {
      /* clipboard blocked — the URL is visible on screen anyway */
    }
  };

  const register = (c: WebClient) => {
    const type = c.id === 'gemini' ? 'web_gemini' : c.id === 'chatgpt' ? 'web_chatgpt' : 'web_custom';
    if (aiProviders.some((p) => p.webUrl === c.url)) return;
    upsertAiProvider({
      name: `${c.name} (web)`,
      type,
      models: [],
      webUrl: c.url,
      authInWebView: c.requiresAuth,
    });
  };

  return (
    <PageBody>
      <PageHeader
        eyebrow="AI Assist"
        eyebrowIcon={<Globe className="h-3.5 w-3.5" />}
        title="Web clients"
        description="Browser-based AI front-ends you already have access to. NexWork opens them in your own browser so your existing login applies."
      />

      <div className="grid gap-4 sm:grid-cols-2">
        {WEB_CLIENTS.map((c) => {
          const registered = aiProviders.some((p) => p.webUrl === c.url);
          return (
            <Panel
              key={c.id}
              title={
                <span className="flex flex-wrap items-center gap-2">
                  {c.name}
                  {c.requiresAuth ? (
                    <Badge variant="muted" size="sm">
                      sign-in required
                    </Badge>
                  ) : (
                    <Badge variant="success" size="sm">
                      no sign-in
                    </Badge>
                  )}
                  {registered ? (
                    <Badge variant="info" size="sm">
                      registered
                    </Badge>
                  ) : null}
                </span>
              }
              actions={
                <>
                  <button
                    type="button"
                    onClick={() => void copy(c.id, c.url)}
                    className="btn-icon btn-icon-sm text-ink-600 hover:bg-night-800 hover:text-ink-700"
                    aria-label={`Copy ${c.name} URL`}
                  >
                    {copied === c.id ? (
                      <Check className="h-4 w-4 text-ink-500" />
                    ) : (
                      <Copy className="h-4 w-4" />
                    )}
                  </button>
                  <a
                    href={c.url}
                    target="_blank"
                    rel="noreferrer noopener"
                    className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-surface px-3 py-1.5 text-xs font-medium text-ink-800 shadow-soft hover:bg-surface-soft"
                  >
                    Open
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                </>
              }
            >
              <p className="text-sm text-ink-600">{c.blurb}</p>
              <p className="mt-3 break-all rounded-lg bg-surface-soft px-3 py-1.5 font-mono text-xs text-ink-500">
                {c.url}
              </p>
              <ul className="mt-3 space-y-1">
                {c.notes.map((n) => (
                  <li key={n} className="text-xs text-ink-500">
                    · {n}
                  </li>
                ))}
              </ul>
              <div className="mt-4">
                <Button
                  size="sm"
                  variant={registered ? 'ghost' : 'secondary'}
                  disabled={registered}
                  onClick={() => register(c)}
                >
                  {registered ? 'Already registered' : 'Register as provider'}
                </Button>
              </div>
            </Panel>
          );
        })}
      </div>

      <Panel className="mt-4" title="Packaging for desktop">
        <p className="text-sm leading-relaxed text-ink-600">
          When built with Tauri, these URLs can be embedded in an in-app WebView instead of opening
          an external browser. Configure <code className="rounded bg-night-800 px-1">webUrl</code> on the
          provider and allow-list the origins in the Tauri config. Until then the external-browser
          route above is the supported path.
        </p>
      </Panel>
    </PageBody>
  );
};
