import { create } from 'zustand';
import { scopedKey } from '@/shared/store/storageScope';
import { uid } from '@/shared/utils/id';
import {
  DEFAULT_FREE_MODEL,
  type FreeGeminiModel,
  type GeminiTurn,
} from '@/modules/ai/utils/geminiClient';

/**
 * Base key for chat history, namespaced per account.
 *
 * Was a fixed string shared by every account on the machine, so a second operator
 * inherited the first operator's transcripts. `scopedKey` returns the base unchanged
 * when nobody is signed in, which is the documented unconfigured-build behaviour.
 */
const STORAGE_KEY_BASE = 'workos::chats::v1';

const STORAGE_KEY = (): string => scopedKey(STORAGE_KEY_BASE);

export interface ChatSession {
  id: string;
  title: string;
  turns: GeminiTurn[];
  model: FreeGeminiModel;
  createdAt: string;
  updatedAt: string;
}

interface ChatState {
  sessions: ChatSession[];
  activeId: string | null;
}

interface ChatActions {
  createSession: (title: string) => ChatSession;
  removeSession: (id: string) => void;
  setActive: (id: string) => void;
  appendTurn: (sessionId: string, turn: GeminiTurn) => void;
  clearTurns: (sessionId: string) => void;
  setModel: (sessionId: string, model: FreeGeminiModel) => void;
}

export type ChatStore = ChatState & ChatActions;

/** Trims stored history so localStorage cannot grow without bound. */
const MAX_SESSIONS = 30;
const MAX_TURNS = 60;

function persist(state: ChatState): void {
  if (typeof window === 'undefined') return;
  try {
    const sessions = state.sessions.slice(0, MAX_SESSIONS).map((s) => ({
      ...s,
      turns: s.turns.slice(-MAX_TURNS),
    }));
    window.localStorage.setItem(STORAGE_KEY(), JSON.stringify({ ...state, sessions }));
  } catch {
    /* quota or private mode — history stays in memory for this session */
  }
}

function load(): ChatState {
  if (typeof window === 'undefined') return { sessions: [], activeId: null };
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY());
    if (!raw) return { sessions: [], activeId: null };
    const parsed = JSON.parse(raw) as Partial<ChatState>;
    if (!Array.isArray(parsed.sessions)) return { sessions: [], activeId: null };
    return { sessions: parsed.sessions, activeId: parsed.activeId ?? null };
  } catch {
    return { sessions: [], activeId: null };
  }
}

const initial = load();

export const useChatStore = create<ChatStore>((set, get) => {
  const commit = (next: ChatState) => {
    set(next);
    persist(next);
  };

  return {
    sessions: initial.sessions,
    activeId: initial.activeId,

    createSession: (title) => {
      const now = new Date().toISOString();
      const session: ChatSession = {
        id: uid(),
        title: title.trim() || 'Untitled session',
        turns: [],
        model: DEFAULT_FREE_MODEL,
        createdAt: now,
        updatedAt: now,
      };
      commit({ sessions: [session, ...get().sessions], activeId: session.id });
      return session;
    },

    removeSession: (id) => {
      const sessions = get().sessions.filter((s) => s.id !== id);
      commit({
        sessions,
        activeId: get().activeId === id ? (sessions[0]?.id ?? null) : get().activeId,
      });
    },

    setActive: (id) => commit({ sessions: get().sessions, activeId: id }),

    appendTurn: (sessionId, turn) => {
      commit({
        sessions: get().sessions.map((s) =>
          s.id === sessionId
            ? { ...s, turns: [...s.turns, turn], updatedAt: new Date().toISOString() }
            : s,
        ),
        activeId: get().activeId,
      });
    },

    clearTurns: (sessionId) => {
      commit({
        sessions: get().sessions.map((s) =>
          s.id === sessionId ? { ...s, turns: [], updatedAt: new Date().toISOString() } : s,
        ),
        activeId: get().activeId,
      });
    },

    setModel: (sessionId, model) => {
      commit({
        sessions: get().sessions.map((s) => (s.id === sessionId ? { ...s, model } : s)),
        activeId: get().activeId,
      });
    },
  };
});
