import type { AIProvider } from '@/shared/types';

/**
 * AI provider registry.
 *
 * One table describes every backend NexWork can talk to. Four request shapes
 * cover all of them:
 *
 * - `gemini`            native `generateContent`
 * - `openai-compatible` `chat/completions` (ChatGPT, Space Bunny, Omni Route)
 * - `anthropic`         `messages`
 *
 * Space Bunny and Omni Route are both exposed as OpenAI-compatible rather than
 * given bespoke transports: both speak `chat/completions`, so reusing the
 * `openai` shape is what keeps this maintainable. Their base URLs are
 * configurable because neither has a single canonical public host.
 */

export type Transport = 'gemini' | 'openai-compatible' | 'anthropic';

export interface AIModel {
  id: string;
  label: string;
  /** Free to use. Only these are dialled on a free-tier key. */
  free: boolean;
}

export interface ProviderDef {
  id: AIProvider['type'];
  /** Short label used in the UI. */
  label: string;
  /** One-line description shown under the label. */
  blurb: string;
  transport: Transport;
  /** Overridable so a self-hosted or regional endpoint can be used. */
  baseUrl: string;
  /** Where the user obtains a key. */
  keyUrl: string;
  /** Extra headers the transport requires. */
  authHeader: 'x-goog-api-key' | 'authorization-bearer' | 'x-api-key';
  models: AIModel[];
  /** Default model id. */
  defaultModel: string;
}

export const PROVIDERS: Record<string, ProviderDef> = {
  gemini: {
    id: 'gemini',
    label: 'Gemini',
    blurb: 'Google AI Studio. Free tier, several keys rotated automatically.',
    transport: 'gemini',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    keyUrl: 'https://aistudio.google.com/apikey',
    authHeader: 'x-goog-api-key',
    models: [
      { id: 'gemini-2.0-flash', label: 'Gemini 2.0 Flash', free: true },
      { id: 'gemini-1.5-flash', label: 'Gemini 1.5 Flash', free: true },
      { id: 'gemini-1.5-flash-8b', label: 'Gemini 1.5 Flash 8B', free: true },
    ],
    defaultModel: 'gemini-2.0-flash',
  },

  openai: {
    id: 'openai',
    label: 'ChatGPT',
    blurb: 'OpenAI. Bring your own key; usage is billed to your account.',
    transport: 'openai-compatible',
    baseUrl: 'https://api.openai.com/v1',
    keyUrl: 'https://platform.openai.com/api-keys',
    authHeader: 'authorization-bearer',
    models: [
      { id: 'gpt-4o-mini', label: 'GPT-4o mini', free: false },
      { id: 'gpt-4o', label: 'GPT-4o', free: false },
      { id: 'gpt-4.1-mini', label: 'GPT-4.1 mini', free: false },
    ],
    defaultModel: 'gpt-4o-mini',
  },

  anthropic: {
    id: 'anthropic',
    label: 'Claude',
    blurb: 'Anthropic. Requires the `anthropic-dangerous-direct-browser-access` header.',
    transport: 'anthropic',
    baseUrl: 'https://api.anthropic.com/v1',
    keyUrl: 'https://console.anthropic.com/settings/keys',
    authHeader: 'x-api-key',
    models: [
      { id: 'claude-3-5-haiku-latest', label: 'Claude 3.5 Haiku', free: false },
      { id: 'claude-3-7-sonnet-latest', label: 'Claude 3.7 Sonnet', free: false },
    ],
    defaultModel: 'claude-3-5-haiku-latest',
  },

  openai_compatible: {
    id: 'openai_compatible',
    label: 'Space Bunny',
    blurb: 'OpenAI-compatible endpoint. Point the base URL at your own gateway.',
    transport: 'openai-compatible',
    baseUrl: 'https://api.spacebunny.ai/v1',
    keyUrl: '',
    authHeader: 'authorization-bearer',
    models: [
      { id: 'space-bunny-free', label: 'Space Bunny Free', free: true },
      { id: 'space-bunny', label: 'Space Bunny', free: false },
    ],
    defaultModel: 'space-bunny-free',
  },

  openrouter: {
    id: 'openrouter',
    label: 'Omni Route',
    blurb: 'OpenRouter-compatible. One key, many upstream models.',
    transport: 'openai-compatible',
    baseUrl: 'https://openrouter.ai/api/v1',
    keyUrl: 'https://openrouter.ai/keys',
    authHeader: 'authorization-bearer',
    models: [
      { id: 'meta-llama/llama-3.3-70b-instruct:free', label: 'Llama 3.3 70B (free)', free: true },
      { id: 'mistralai/mistral-small', label: 'Mistral Small', free: false },
      { id: 'anthropic/claude-3.5-haiku', label: 'Claude 3.5 Haiku via Omni Route', free: false },
    ],
    defaultModel: 'meta-llama/llama-3.3-70b-instruct:free',
  },
};

export const PROVIDER_ORDER: AIProvider['type'][] = [
  'gemini',
  'openai',
  'anthropic',
  'openai_compatible',
  'openrouter',
];

export function getProvider(id: string): ProviderDef {
  return PROVIDERS[id] ?? PROVIDERS.gemini;
}

/** Models a provider will actually let the app call for a given key tier. */
export function modelsFor(id: string, freeOnly: boolean): AIModel[] {
  const p = getProvider(id);
  return freeOnly ? p.models.filter((m) => m.free) : p.models;
}

/**
 * Cheap model used to validate a key without spending meaningful tokens.
 * Falls back to the provider default when nothing is flagged free.
 */
export function probeModelFor(id: string): string {
  const p = getProvider(id);
  return p.models.find((m) => m.free)?.id ?? p.defaultModel;
}
