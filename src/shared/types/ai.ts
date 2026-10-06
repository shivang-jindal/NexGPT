export type AIProviderType =
  | 'openai_compatible'
  | 'gemini'
  | 'openrouter'
  | 'openai'
  | 'anthropic'
  | 'groq'
  | 'mistral'
  | 'ollama'
  | 'web_gemini'
  | 'web_chatgpt'
  | 'web_custom'
  | 'none';

export interface AIProvider {
  id: string;
  name: string;
  type: AIProviderType;
  enabled: boolean;
  defaultModel?: string;
  models: string[];
  apiKey?: string;
  baseUrl?: string;
  temperature: number;
  maxTokens?: number;
  systemPrompt?: string;
  webUrl?: string;
  authInWebView: boolean;
  headers?: Record<string, string>;
  createdAt: string;
  updatedAt: string;
}

export interface AIChatMessage {
  id: string;
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string;
  createdAt: string;
}

export interface AIChatSession {
  id: string;
  title: string;
  providerId: string;
  model?: string;
  messages: AIChatMessage[];
  temperature: number;
  createdAt: string;
  updatedAt: string;
}
