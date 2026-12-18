import { adoptLegacyState, scopedKey } from '@/shared/store/storageScope';
import { create } from 'zustand';
import { useEffect } from 'react';
import type {
  StockItem,
  StockChangeLog,
  AudienceContact,
  AudienceList,
  WhatsAppSession,
  WhatsAppCampaign,
  WhatsAppMessageLog,
  CampaignRecipient,
  MessageTemplate,
  AIProvider,
  AIChatSession,
  AutomationRule,
  AutomationLog,
  OutOfStockPromptEvent,
  AppSettings,
  LocalAuditLog,
  RestockEntry,
} from '@/shared/types';
import { uid } from '@/shared/utils/id';
import { normalizePhone } from '@/shared/utils/phone';
import { sendViaDeepLink, sendViaSocket, sendBulkViaBridge } from '@/modules/whatsapp/transport';
import { useWorkOSStore } from '@/shared/store/useWorkOSStore';
import { seedWholesalerSlice } from './seedWholesaler';
import {
  activeEntryFor,
  canTransition,
  resolveReceivedQty,
  suggestReorderQty,
} from '@/modules/inventory/restock';

interface WorkOSState {
  hydrated: boolean;
  stockItems: StockItem[];
  stockChangeLogs: StockChangeLog[];
  audienceContacts: AudienceContact[];
  audienceLists: AudienceList[];
  whatsappSession: WhatsAppSession;
  whatsappCampaigns: WhatsAppCampaign[];
  whatsappMessageLogs: WhatsAppMessageLog[];
  messageTemplates: MessageTemplate[];
  aiProviders: AIProvider[];
  aiChatSessions: AIChatSession[];
  activeAiChatId: string | null;
  automationRules: AutomationRule[];
  automationLogs: AutomationLog[];
  outOfStockPrompts: OutOfStockPromptEvent[];
  appSettings: AppSettings;
  localAuditLogs: LocalAuditLog[];
  /** Purchase queue for low-stock items; see modules/inventory/restock.ts. */
  restockEntries: RestockEntry[];

  addStockItem: (s: Partial<StockItem>) => StockItem;
  updateStockItem: (
    id: string,
    patch: Partial<StockItem>,
    reason?: string,
    source?: StockChangeLog['source'],
  ) => void;
  deleteStockItem: (id: string, reason?: string) => void;
  adjustStock: (
    id: string,
    delta: number,
    reason?: string,
    source?: StockChangeLog['source'],
  ) => void;

  /* --- restock queue -------------------------------------------- */
  /**
   * Puts an item on the purchase queue. An item that is already queued is not
   * duplicated: the existing open entry is returned with `created: false`.
   */
  queueRestock: (input: {
    stockItemId: string;
    qty?: number;
    supplier?: string;
    note?: string;
  }) => { entry: RestockEntry; created: boolean } | null;
  /** Edits the planned quantity, supplier or note of an open entry. */
  updateRestockEntry: (
    id: string,
    patch: Partial<Pick<RestockEntry, 'qty' | 'supplier' | 'note'>>,
  ) => void;
  /** needed → ordered. Refused (false) from any other state. */
  markRestockOrdered: (id: string, supplier?: string) => boolean;
  /**
   * ordered → received, adding the received units to stock in the same
   * transaction so the queue and the stock table cannot disagree.
   */
  receiveRestock: (
    id: string,
    receivedQty?: number,
    note?: string,
  ) => { ok: boolean; error?: string; entry?: RestockEntry };
  /** needed|ordered → cancelled. Never touches stock. */
  cancelRestock: (id: string, note?: string) => boolean;
  /** Drops a terminal entry from the list. Open entries must be cancelled first. */
  removeRestockEntry: (id: string) => boolean;

  setWhatsAppSession: (s: Partial<WhatsAppSession>) => void;
  resetWhatsAppSession: () => void;

  /* --- audience ------------------------------------------------- */
  addContact: (c: Partial<AudienceContact> & { name: string; phone: string }) => AudienceContact;
  updateContact: (id: string, patch: Partial<AudienceContact>) => void;
  deleteContact: (id: string) => void;
  toggleContactOptIn: (id: string, optedIn?: boolean) => void;
  /** Records one outbound/inbound message so delivery statuses have something to update. */
  addMessageLog: (
    log: Partial<WhatsAppMessageLog> & {
      phone: string;
      body: string;
      direction: WhatsAppMessageLog['direction'];
      status: WhatsAppMessageLog['status'];
    },
  ) => WhatsAppMessageLog;
  /** Merges Meta delivery statuses into a logged message. */
  updateMessageLog: (id: string, patch: Partial<WhatsAppMessageLog>) => void;
  addAudienceList: (l: Partial<AudienceList> & { name: string }) => AudienceList;
  updateAudienceList: (id: string, patch: Partial<AudienceList>) => void;
  deleteAudienceList: (id: string) => void;

  /* --- templates ------------------------------------------------ */
  addTemplate: (t: Partial<MessageTemplate> & { name: string; content: string }) => MessageTemplate;
  updateTemplate: (id: string, patch: Partial<MessageTemplate>) => void;
  deleteTemplate: (id: string) => void;
  /** Substitutes `{{var}}` placeholders from the supplied values. */
  renderTemplate: (id: string, values: Record<string, string>) => string;

  /* --- campaigns ------------------------------------------------ */
  addCampaign: (c: Partial<WhatsAppCampaign> & { name: string }) => WhatsAppCampaign;
  updateCampaign: (id: string, patch: Partial<WhatsAppCampaign>) => void;
  deleteCampaign: (id: string) => void;
  /**
   * Runs a campaign against its resolved recipients.
   *
   * Behaviour depends on the available transport (see
   * `modules/whatsapp/transport.ts`):
   *
   * - **dry run** — logs every recipient, sends nothing.
   * - **click-to-chat** — opens `wa.me` per recipient with the message
   *   pre-filled. A real, WhatsApp-approved path; the operator confirms each.
   * - **socket** — reserved for the Tauri / whatsapp-web.js build. Reports
   *   `unsupported` until that exists, and marks recipients `skipped` with a
   *   reason rather than silently "succeeding".
   */
  runCampaign: (id: string) => Promise<WhatsAppCampaign>;

  /* --- ai ------------------------------------------------------- */
  upsertAiProvider: (p: Partial<AIProvider> & { name: string; type: AIProvider['type'] }) => AIProvider;
  deleteAiProvider: (id: string) => void;
  addAiChat: (s: Partial<AIChatSession> & { title: string }) => AIChatSession;
  setActiveAiChat: (id: string | null) => void;
  deleteAiChat: (id: string) => void;

  /* --- automation ----------------------------------------------- */
  addAutomationRule: (r: Partial<AutomationRule> & { name: string }) => AutomationRule;
  updateAutomationRule: (id: string, patch: Partial<AutomationRule>) => void;
  deleteAutomationRule: (id: string) => void;
  resolveOutOfStockPrompt: (
    id: string,
    choice: OutOfStockPromptEvent['choice'],
    note?: string,
    replySent?: boolean,
  ) => void;
  /**
   * Records an operator-required event from the WhatsApp engine as a prompt.
   * Idempotent by event id: refreshing the engine log must not duplicate rows.
   */
  ingestOperatorPrompt: (event: {
    id: string;
    at: string;
    from: string;
    body: string;
    ruleId?: string | null;
    stockItemId?: string | null;
    stockItemName?: string | null;
  }) => void;

  /* --- settings ------------------------------------------------- */
  updateAppSettings: (patch: Partial<AppSettings>) => void;
  resetWholesalerData: () => void;

  /* --- toasts --------------------------------------------------- */
  /**
   * Mirrors the project store's toast helper.
   *
   * Both domains notify the same toast viewport, so the signature is
   * intentionally identical (object or positional form).
   */
  pushToast: (
    input:
      | { kind?: ToastKind; title: string; body?: string }
      | string,
    kind?: ToastKind,
  ) => { id: string; kind: ToastKind; title: string; body?: string };
}

export type ToastKind = 'info' | 'success' | 'warning' | 'error';

/** localStorage key for the textile/wholesaler domain slice. */
/**
 * Namespaced per account. A fixed key would let a second operator signing in
 * on this machine inherit the first operator's records.
 */
const storageKey = (): string => scopedKey('workos-wholesaler::v1');

const defaultWhatsAppSession: WhatsAppSession = {
  id: 'wa-session',
  status: 'disconnected',
};

const defaultSettings: AppSettings = {
  appName: 'NexGPT',
  shopName: 'Wholesale Textile Shop',
  operatorName: 'Operator',
  operatorEmail: '',
  region: 'Asia/Kolkata',
  theme: 'light',
  onboardingDone: false,
  localStorageOnly: true,
  exportPath: undefined,
  enableSounds: true,
  confirmDestructive: true,
  whatsapp: {
    throttleMs: 1200,
    maxRetries: 3,
    dryRunDefault: true,
    autoMarkRead: false,
    ignoreGroups: true,
    onlyContacts: true,
  },
  inventory: {
    negativeStockAllowed: false,
    outOfStockIsZero: true,
    logAllChanges: true,
    autoDeductOnSale: false,
    lowStockAlert: true,
  },
  ai: {
    defaultProviderId: undefined,
    preferFreeModels: true,
    hideKeysInUI: true,
    useWebViewDefault: true,
  },
  automation: {
    enabled: false,
    globalCooldownMs: 30000,
  },
  privacy: {
    neverSendInventoryToAI: true,
  },
};

const seedStock: StockItem[] = [
  {
    id: 'st-1',
    name: 'Cotton Saree Set - Mixed',
    code: 'CS-001',
    category: 'Saree Sets',
    type: 'set',
    unit: 'set',
    qty: 120,
    minQty: 20,
    costPrice: 850,
    sellingPrice: 1200,
    mrp: 1500,
    location: 'Rack A',
    tags: ['cotton', 'mixed'],
    active: true,
    notes: '',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  },
];

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export const useWorkOSWholesalerStore = create<WorkOSState>((set, get) => ({
  hydrated: false,
  stockItems: seedStock,
  stockChangeLogs: [],
  audienceContacts: [],
  audienceLists: [],
  whatsappSession: defaultWhatsAppSession,
  whatsappCampaigns: [],
  whatsappMessageLogs: [],
  messageTemplates: [],
  aiProviders: [],
  aiChatSessions: [],
  activeAiChatId: null,
  automationRules: [],
  automationLogs: [],
  outOfStockPrompts: [],
  appSettings: defaultSettings,
  localAuditLogs: [],
  restockEntries: [],

  addStockItem: (s) => {
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    const item: StockItem = {
      id,
      name: s.name || 'Unnamed Item',
      code: s.code,
      category: s.category || 'Other',
      type: s.type || 'single',
      unit: s.unit || 'pcs',
      qty: s.qty ?? 0,
      minQty: s.minQty ?? 0,
      maxQty: s.maxQty,
      costPrice: s.costPrice,
      sellingPrice: s.sellingPrice,
      mrp: s.mrp,
      hsnCode: s.hsnCode,
      location: s.location,
      tags: s.tags || [],
      variants: s.variants,
      components: s.components,
      active: s.active ?? true,
      notes: s.notes,
      createdAt: now,
      updatedAt: now,
    };
    const log: StockChangeLog = {
      id: crypto.randomUUID(),
      stockItemId: id,
      stockItemName: item.name,
      action: 'create',
      field: 'other',
      oldValue: null,
      newValue: JSON.stringify(item),
      delta: item.qty,
      reason: s.notes || 'Created',
      changedBy: get().appSettings.operatorName || 'System',
      source: 'manual',
      meta: { created: true },
      createdAt: now,
    };
    set({
      stockItems: [...get().stockItems, item],
      stockChangeLogs: [...get().stockChangeLogs, log],
    });
    return item;
  },

  updateStockItem: (id, patch, reason = 'Update', source = 'manual') => {
    const items = get().stockItems;
    const idx = items.findIndex((i) => i.id === id);
    if (idx < 0) return;
    const old = items[idx];
    const updated = { ...old, ...patch, updatedAt: new Date().toISOString() };
    const log: StockChangeLog = {
      id: crypto.randomUUID(),
      stockItemId: id,
      stockItemName: updated.name,
      action: 'update',
      field: 'other',
      oldValue: JSON.stringify(old),
      newValue: JSON.stringify(updated),
      delta: updated.qty - old.qty,
      reason,
      changedBy: get().appSettings.operatorName || 'System',
      source,
      createdAt: new Date().toISOString(),
    };
    const next = [...items];
    next[idx] = updated;
    set({
      stockItems: next,
      stockChangeLogs: [...get().stockChangeLogs, log],
    });
  },

  deleteStockItem: (id, reason = 'Deleted') => {
    const items = get().stockItems;
    const old = items.find((i) => i.id === id);
    if (!old) return;
    const now = new Date().toISOString();
    const log: StockChangeLog = {
      id: crypto.randomUUID(),
      stockItemId: id,
      stockItemName: old.name,
      action: 'delete',
      field: 'other',
      oldValue: JSON.stringify(old),
      newValue: null,
      delta: -old.qty,
      reason,
      changedBy: get().appSettings.operatorName || 'System',
      source: 'manual',
      createdAt: now,
    };
    set({
      stockItems: items.filter((i) => i.id !== id),
      stockChangeLogs: [...get().stockChangeLogs, log],
    });
  },

  adjustStock: (id, delta, reason = 'Adjustment', source = 'manual') => {
    const items = get().stockItems;
    const idx = items.findIndex((i) => i.id === id);
    if (idx < 0) return;
    const old = items[idx];
    const newQty = old.qty + delta;
    const now = new Date().toISOString();
    const updated = { ...old, qty: newQty, updatedAt: now };
    const log: StockChangeLog = {
      id: crypto.randomUUID(),
      stockItemId: id,
      stockItemName: updated.name,
      action: delta >= 0 ? 'in' : 'out',
      field: 'qty',
      oldValue: String(old.qty),
      newValue: String(newQty),
      delta,
      reason,
      changedBy: get().appSettings.operatorName || 'System',
      source,
      createdAt: now,
    };
    const next = [...items];
    next[idx] = updated;
    set({
      stockItems: next,
      stockChangeLogs: [...get().stockChangeLogs, log],
    });
  },

  /* ---------------- restock queue ---------------- */

  queueRestock: ({ stockItemId, qty, supplier, note }) => {
    const item = get().stockItems.find((i) => i.id === stockItemId);
    if (!item) return null;

    const existing = activeEntryFor(get().restockEntries, stockItemId);
    if (existing) {
      // Never duplicate an open line. Report the existing one so the caller can
      // say "already on the list" instead of silently doing nothing.
      return { entry: existing, created: false };
    }

    const now = new Date().toISOString();
    const planned = Math.max(1, Math.floor(qty ?? suggestReorderQty(item)));
    const entry: RestockEntry = {
      id: uid(),
      stockItemId,
      stockItemName: item.name,
      unit: item.unit,
      qty: planned,
      status: 'needed',
      supplier: supplier?.trim() || undefined,
      note: note?.trim() || undefined,
      createdAt: now,
      updatedAt: now,
    };
    set((s) => ({ restockEntries: [entry, ...s.restockEntries] }));
    return { entry, created: true };
  },

  updateRestockEntry: (id, patch) => {
    set((s) => ({
      restockEntries: s.restockEntries.map((e) => {
        if (e.id !== id || !(e.status === 'needed' || e.status === 'ordered')) return e;
        const qty = patch.qty === undefined ? e.qty : Math.max(1, Math.floor(patch.qty));
        return { ...e, ...patch, qty, updatedAt: new Date().toISOString() };
      }),
    }));
  },

  markRestockOrdered: (id, supplier) => {
    const entry = get().restockEntries.find((e) => e.id === id);
    if (!entry || !canTransition(entry.status, 'ordered')) return false;
    const now = new Date().toISOString();
    set((s) => ({
      restockEntries: s.restockEntries.map((e) =>
        e.id === id
          ? {
              ...e,
              status: 'ordered',
              supplier: supplier?.trim() || e.supplier,
              orderedAt: now,
              updatedAt: now,
            }
          : e,
      ),
    }));
    return true;
  },

  receiveRestock: (id, receivedQty, note) => {
    const entry = get().restockEntries.find((e) => e.id === id);
    if (!entry) return { ok: false, error: 'Restock entry not found.' };
    if (!canTransition(entry.status, 'received')) {
      return { ok: false, error: `Cannot receive an entry that is ${entry.status}.` };
    }
    const item = get().stockItems.find((i) => i.id === entry.stockItemId);
    if (!item) {
      // Receiving into a deleted item would lose the units. Refuse and say so.
      return { ok: false, error: 'The stock item no longer exists. Cancel this entry instead.' };
    }

    const qty = resolveReceivedQty(entry, receivedQty);
    if (qty > 0) {
      get().adjustStock(
        entry.stockItemId,
        qty,
        `Restock received${entry.supplier ? ` from ${entry.supplier}` : ''}${note ? `: ${note}` : ''}`,
        'purchase',
      );
    }

    const now = new Date().toISOString();
    let updated: RestockEntry | undefined;
    set((s) => ({
      restockEntries: s.restockEntries.map((e) => {
        if (e.id !== id) return e;
        updated = {
          ...e,
          status: 'received',
          receivedQty: qty,
          receivedAt: now,
          note: note?.trim() || e.note,
          updatedAt: now,
        };
        return updated;
      }),
    }));
    return { ok: true, entry: updated };
  },

  cancelRestock: (id, note) => {
    const entry = get().restockEntries.find((e) => e.id === id);
    if (!entry || !canTransition(entry.status, 'cancelled')) return false;
    const now = new Date().toISOString();
    set((s) => ({
      restockEntries: s.restockEntries.map((e) =>
        e.id === id
          ? {
              ...e,
              status: 'cancelled',
              note: note?.trim() || e.note,
              updatedAt: now,
            }
          : e,
      ),
    }));
    return true;
  },

  removeRestockEntry: (id) => {
    const entry = get().restockEntries.find((e) => e.id === id);
    if (!entry || entry.status === 'needed' || entry.status === 'ordered') return false;
    set((s) => ({ restockEntries: s.restockEntries.filter((e) => e.id !== id) }));
    return true;
  },

  setWhatsAppSession: (s) => {
    set({
      whatsappSession: { ...get().whatsappSession, ...s },
    });
  },

  resetWhatsAppSession: () => {
    set({
      whatsappSession: defaultWhatsAppSession,
    });
  },

  /* ---------------- audience ---------------- */

  addContact: (c) => {
    const now = new Date().toISOString();
    const contact: AudienceContact = {
      id: uid(),
      name: c.name,
      // Stored in E.164 so campaign logs and templates agree on one format.
      phone: normalizePhone(c.phone),
      tags: c.tags ?? [],
      projectId: c.projectId,
      notes: c.notes,
      blocked: c.blocked ?? false,
      // WhatsApp consent: false by default. No message may be sent to a contact
      // who has not explicitly opted in — WhatsApp treats unsolicited messaging
      // as a ban-worthy offence.
      optedIn: false,
      createdAt: now,
      updatedAt: now,
    };
    set((s) => ({ audienceContacts: [...s.audienceContacts, contact] }));
    return contact;
  },

  updateContact: (id, patch) => {
    set((s) => ({
      audienceContacts: s.audienceContacts.map((c) =>
        c.id === id
          ? { ...c, ...patch, phone: patch.phone ? normalizePhone(patch.phone) : c.phone, updatedAt: new Date().toISOString() }
          : c,
      ),
    }));
  },

  deleteContact: (id) => {
    set((s) => ({
      audienceContacts: s.audienceContacts.filter((c) => c.id !== id),
      // Keep lists consistent: drop the dangling membership.
      audienceLists: s.audienceLists.map((l) => ({
        ...l,
        contactIds: l.contactIds.filter((cid) => cid !== id),
      })),
    }));
  },

  /** Opts a contact in or out of WhatsApp messaging.
   *
   * Opting out sets `optedOutAt` and takes precedence over `optedIn`. Opting back
   * in clears `optedOutAt`. This is enforced at every send path — transport,
   * bridge, and campaign runner — so an opted-out contact can never receive a
   * message, even by mistake.
   */
  toggleContactOptIn: (id, optedIn) => {
    const now = new Date().toISOString();
    set((s) => ({
      audienceContacts: s.audienceContacts.map((c) =>
        c.id === id
          ? {
              ...c,
              optedIn: optedIn ?? !c.optedIn,
              ...(optedIn === false ? { optedOutAt: now } : { optedOutAt: undefined }),
              updatedAt: now,
            }
          : c,
      ),
    }));
  },

  addMessageLog: (log) => {
    const entry: WhatsAppMessageLog = {
      id: uid(),
      direction: log.direction,
      campaignId: log.campaignId,
      chatId: log.chatId,
      phone: log.phone,
      name: log.name,
      body: log.body,
      status: log.status,
      error: log.error,
      messageId: log.messageId,
      mediaType: log.mediaType ?? 'none',
      mediaPath: log.mediaPath,
      createdAt: log.createdAt ?? new Date().toISOString(),
    };
    set((s) => ({ whatsappMessageLogs: [entry, ...s.whatsappMessageLogs] }));
    return entry;
  },

  updateMessageLog: (id, patch) => {
    set((s) => ({
      whatsappMessageLogs: s.whatsappMessageLogs.map((m) => (m.id === id ? { ...m, ...patch } : m)),
    }));
  },

  addAudienceList: (l) => {
    const now = new Date().toISOString();
    const list: AudienceList = {
      id: uid(),
      name: l.name,
      description: l.description,
      contactIds: l.contactIds ?? [],
      tags: l.tags ?? [],
      active: l.active ?? true,
      createdAt: now,
      updatedAt: now,
    };
    set((s) => ({ audienceLists: [...s.audienceLists, list] }));
    return list;
  },

  updateAudienceList: (id, patch) => {
    set((s) => ({
      audienceLists: s.audienceLists.map((l) =>
        l.id === id ? { ...l, ...patch, updatedAt: new Date().toISOString() } : l,
      ),
    }));
  },

  deleteAudienceList: (id) => {
    set((s) => ({ audienceLists: s.audienceLists.filter((l) => l.id !== id) }));
  },

  /* ---------------- templates ---------------- */

  addTemplate: (t) => {
    const now = new Date().toISOString();
    const content = t.content;
    const template: MessageTemplate = {
      id: uid(),
      name: t.name,
      content,
      // Variables are discovered from `{{placeholder}}` tokens in the body.
      variables: t.variables ?? Array.from(content.matchAll(/\{\{\s*([\w.]+)\s*\}\}/g)).map((m) => m[1]),
      category: t.category ?? 'promotional',
      active: t.active ?? true,
      createdAt: now,
      updatedAt: now,
    };
    set((s) => ({ messageTemplates: [...s.messageTemplates, template] }));
    return template;
  },

  updateTemplate: (id, patch) => {
    set((s) => ({
      messageTemplates: s.messageTemplates.map((t) =>
        t.id === id
          ? {
              ...t,
              ...patch,
              variables:
                patch.content != null
                  ? Array.from(patch.content.matchAll(/\{\{\s*([\w.]+)\s*\}\}/g)).map((m) => m[1])
                  : t.variables,
              updatedAt: new Date().toISOString(),
            }
          : t,
      ),
    }));
  },

  deleteTemplate: (id) => {
    set((s) => ({ messageTemplates: s.messageTemplates.filter((t) => t.id !== id) }));
  },

  renderTemplate: (id, values) => {
    const t = get().messageTemplates.find((x) => x.id === id);
    if (!t) return '';
    return t.content.replace(/\{\{\s*([\w.]+)\s*\}\}/g, (whole, key: string) => values[key] ?? whole);
  },

  /* ---------------- campaigns ---------------- */

  addCampaign: (c) => {
    const now = new Date().toISOString();
    const recipients = c.recipients ?? [];
    const campaign: WhatsAppCampaign = {
      id: uid(),
      name: c.name,
      projectId: c.projectId,
      audienceListId: c.audienceListId,
      recipientIds: c.recipientIds ?? recipients.map((r) => r.contactId),
      useAll: c.useAll ?? false,
      templateId: c.templateId,
      message: c.message ?? '',
      status: 'draft',
      scheduledAt: c.scheduledAt,
      total: recipients.length,
      sent: 0,
      failed: 0,
      skipped: 0,
      throttleMs: c.throttleMs ?? defaultSettings.whatsapp.throttleMs,
      maxRetries: c.maxRetries ?? defaultSettings.whatsapp.maxRetries,
      dryRun: c.dryRun ?? defaultSettings.whatsapp.dryRunDefault,
      notes: c.notes,
      createdAt: now,
      updatedAt: now,
      recipients,
    };
    set((s) => ({ whatsappCampaigns: [campaign, ...s.whatsappCampaigns] }));
    return campaign;
  },

  updateCampaign: (id, patch) => {
    set((s) => ({
      whatsappCampaigns: s.whatsappCampaigns.map((c) =>
        c.id === id ? { ...c, ...patch, updatedAt: new Date().toISOString() } : c,
      ),
    }));
  },

  deleteCampaign: (id) => {
    set((s) => ({ whatsappCampaigns: s.whatsappCampaigns.filter((c) => c.id !== id) }));
  },

  runCampaign: async (id) => {
    const s0 = get();
    const campaign = s0.whatsappCampaigns.find((c) => c.id === id);
    if (!campaign) throw new Error('Campaign not found');
    if (campaign.status === 'running') throw new Error('Campaign already running');

    // Resolve the audience: explicit recipients, or the selected list, or all.
    let targets: CampaignRecipient[] = [...campaign.recipients];
    if (targets.length === 0) {
      const contacts = campaign.useAll
        ? s0.audienceContacts
        : s0.audienceContacts.filter((c) => campaign.recipientIds?.includes(c.id) || campaign.audienceListId === undefined
            ? campaign.recipientIds?.includes(c.id)
            : false);
      const list = campaign.audienceListId
        ? s0.audienceLists.find((l) => l.id === campaign.audienceListId)
        : undefined;
      const allowed = list ? new Set(list.contactIds) : null;
      targets = contacts
        .filter((c) => (allowed ? allowed.has(c.id) : true))
        .map((c) => ({
          contactId: c.id,
          phone: c.phone,
          name: c.name,
          status: 'pending' as const,
          retries: 0,
        }));
    }

    const message = campaign.templateId
      ? get().renderTemplate(campaign.templateId, Object.fromEntries(targets.map((t) => [t.name, t.name])))
      : campaign.message;

    const startedAt = new Date().toISOString();
    get().updateCampaign(id, {
      status: 'running',
      startedAt,
      total: targets.length,
      sent: 0,
      failed: 0,
      skipped: 0,
      recipients: targets,
    });

    const results: CampaignRecipient[] = [];
    const logs: WhatsAppMessageLog[] = [];
    let sent = 0;
    let failed = 0;
    let skipped = 0;
    let transport: 'socket' | 'deep-link' = 'deep-link';

    // Resolve skips first: blocked contacts, non-opted-in contacts, and dry runs
    // never reach a transport. WhatsApp treats unsolicited messaging as a
    // ban-worthy offence, so consent is checked before any send path.
    for (const target of targets) {
      const contact = s0.audienceContacts.find((c) => c.id === target.contactId);
      if (contact?.blocked) {
        skipped += 1;
        results.push({ ...target, status: 'skipped', error: 'Contact is blocked' });
      } else if (!contact?.optedIn || contact.optedOutAt) {
        skipped += 1;
        results.push({ ...target, status: 'skipped', error: 'Contact has not opted in to WhatsApp messages' });
      } else if (campaign.dryRun) {
        skipped += 1;
        results.push({ ...target, status: 'skipped', error: 'Dry run — nothing was sent' });
      } else {
        results.push(target);
      }
    }

    // Preferred path: one bridge call for the whole campaign. The bridge
    // throttles internally so WhatsApp rate limits are respected.
    const toDeliver = results.filter((r) => r.status === 'pending');
    if (toDeliver.length > 0) {
      const bulk = await sendBulkViaBridge(
        toDeliver.map((r) => ({ phone: r.phone, name: r.name })),
        message,
        campaign.throttleMs,
      );
      if (bulk.sent > 0) transport = 'socket';
      const byPhone = new Map(bulk.results.map((b) => [b.phone, b]));

      for (let i = 0; i < results.length; i++) {
        const r = results[i];
        if (r.status !== 'pending') continue;

        if (byPhone.get(r.phone)?.ok) {
          results[i] = { ...r, status: 'sent', sentAt: new Date().toISOString(), retries: 0 };
          sent += 1;
          continue;
        }

        // Bridge declined (not linked, bad number). Try the single-message
        // socket, then fall back to a click-to-chat link.
        const res = await sendViaSocket(r.phone, message);
        if (res.ok) {
          transport = 'socket';
          results[i] = { ...r, status: 'sent', sentAt: new Date().toISOString(), retries: 0 };
          sent += 1;
        } else if (res.unsupported) {
          const dl = sendViaDeepLink(r.phone, message);
          results[i] = dl.ok
            ? { ...r, status: 'sent', sentAt: new Date().toISOString(), retries: 0, error: dl.error }
            : { ...r, status: 'failed', error: dl.error, retries: campaign.maxRetries };
          if (dl.ok) { sent += 1; } else { failed += 1; }
        } else {
          results[i] = { ...r, status: 'failed', error: res.error, retries: campaign.maxRetries };
          failed += 1;
        }
      }
    }

    // One message-log row per recipient, written after the run completes.
    const loggedAt = new Date().toISOString();
    for (const r of results) {
      logs.push({
        id: uid(),
        direction: 'outbound',
        campaignId: id,
        phone: r.phone,
        name: r.name,
        body: message,
        status: r.status === 'sent' ? 'sent' : r.status === 'failed' ? 'failed' : 'received',
        error: r.error,
        mediaType: 'none',
        createdAt: loggedAt,
      });
    }

    const completedAt = new Date().toISOString();
    set((s) => ({
      whatsappMessageLogs: [...logs.reverse(), ...s.whatsappMessageLogs],
      whatsappCampaigns: s.whatsappCampaigns.map((c) =>
        c.id === id
          ? {
              ...c,
              status: 'completed',
              completedAt,
              sent,
              failed,
              skipped,
              recipients: results,
              notes:
                transport === 'socket'
                  ? 'Sent automatically via the local bridge.'
                  : c.notes,
            }
          : c,
      ),
    }));

    return get().whatsappCampaigns.find((c) => c.id === id)!;
  },

  /* ---------------- ai ---------------- */

  upsertAiProvider: (p) => {
    const now = new Date().toISOString();
    const existing = p.id ? get().aiProviders.find((x) => x.id === p.id) : undefined;
    const provider: AIProvider = {
      id: p.id ?? uid(),
      name: p.name,
      type: p.type,
      enabled: p.enabled ?? existing?.enabled ?? true,
      defaultModel: p.defaultModel ?? existing?.defaultModel,
      models: p.models ?? existing?.models ?? [],
      apiKey: p.apiKey ?? existing?.apiKey,
      baseUrl: p.baseUrl ?? existing?.baseUrl,
      temperature: p.temperature ?? existing?.temperature ?? 0.7,
      maxTokens: p.maxTokens ?? existing?.maxTokens,
      systemPrompt: p.systemPrompt ?? existing?.systemPrompt,
      webUrl: p.webUrl ?? existing?.webUrl,
      authInWebView: p.authInWebView ?? existing?.authInWebView ?? false,
      headers: p.headers ?? existing?.headers,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };
    set((s) => ({
      aiProviders: existing
        ? s.aiProviders.map((x) => (x.id === provider.id ? provider : x))
        : [...s.aiProviders, provider],
      // Never persist the raw key into the mirrored settings object.
      appSettings:
        s.appSettings.ai.defaultProviderId === undefined && s.aiProviders.length === 0
          ? { ...s.appSettings, ai: { ...s.appSettings.ai, defaultProviderId: provider.id } }
          : s.appSettings,
    }));
    return provider;
  },

  deleteAiProvider: (id) => {
    set((s) => ({ aiProviders: s.aiProviders.filter((p) => p.id !== id) }));
  },

  addAiChat: (c) => {
    const now = new Date().toISOString();
    const providers = get().aiProviders;
    const session: AIChatSession = {
      id: uid(),
      title: c.title,
      providerId: c.providerId ?? providers[0]?.id ?? 'demo',
      model: c.model,
      messages: c.messages ?? [],
      temperature: c.temperature ?? 0.7,
      createdAt: now,
      updatedAt: now,
    };
    set((s) => ({
      aiChatSessions: [session, ...s.aiChatSessions],
      activeAiChatId: session.id,
    }));
    return session;
  },

  setActiveAiChat: (id) => set({ activeAiChatId: id }),

  deleteAiChat: (id) => {
    set((s) => {
      const remaining = s.aiChatSessions.filter((c) => c.id !== id);
      return {
        aiChatSessions: remaining,
        activeAiChatId: s.activeAiChatId === id ? (remaining[0]?.id ?? null) : s.activeAiChatId,
      };
    });
  },

  /* ---------------- automation ---------------- */

  addAutomationRule: (r) => {
    const now = new Date().toISOString();
    const rule: AutomationRule = {
      id: uid(),
      name: r.name,
      enabled: r.enabled ?? true,
      priority: r.priority ?? 100,
      scope: r.scope ?? 'all',
      chatIds: r.chatIds,
      tags: r.tags,
      matchType: r.matchType ?? 'contains',
      matchValue: r.matchValue ?? '',
      matchCaseSensitive: r.matchCaseSensitive ?? false,
      requiresQuestionMark: r.requiresQuestionMark ?? false,
      minConfidence: r.minConfidence,
      conditions: r.conditions ?? {},
      action: r.action ?? 'ask_operator',
      replyText: r.replyText,
      templateId: r.templateId,
      aiProviderId: r.aiProviderId,
      aiModel: r.aiModel,
      aiPromptTemplate: r.aiPromptTemplate,
      outOfStockPrompt: r.outOfStockPrompt ?? false,
      outOfStockDefault: r.outOfStockDefault,
      debounceMs: r.debounceMs ?? 5000,
      cooldownHours: r.cooldownHours ?? 24,
      maxPerChatPerDay: r.maxPerChatPerDay ?? 20,
      applyOncePerContact: r.applyOncePerContact,
      logActions: r.logActions ?? true,
      createdAt: now,
      updatedAt: now,
    };
    set((s) => ({ automationRules: [...s.automationRules, rule] }));
    return rule;
  },

  updateAutomationRule: (id, patch) => {
    set((s) => ({
      automationRules: s.automationRules.map((r) =>
        r.id === id ? { ...r, ...patch, updatedAt: new Date().toISOString() } : r,
      ),
    }));
  },

  deleteAutomationRule: (id) => {
    set((s) => ({ automationRules: s.automationRules.filter((r) => r.id !== id) }));
  },

  resolveOutOfStockPrompt: (id, choice, note, replySent) => {
    set((s) => ({
      outOfStockPrompts: s.outOfStockPrompts.map((p) =>
        p.id === id
          ? {
              ...p,
              pending: false,
              choice,
              decidedAt: new Date().toISOString(),
              decidedBy: s.appSettings.operatorName,
              operatorNote: note,
              replySent: replySent ?? p.replySent,
            }
          : p,
      ),
    }));
  },

  ingestOperatorPrompt: (event) => {
    const id = event.id || `engine-${event.at}-${event.from}`;
    if (get().outOfStockPrompts.some((p) => p.id === id)) return;
    const prompt: OutOfStockPromptEvent = {
      id,
      chatId: event.from,
      phone: normalizePhone(event.from),
      stockItemId: event.stockItemId ?? '',
      stockItemName: event.stockItemName || 'Unspecified item',
      incomingMessage: event.body,
      ruleId: event.ruleId ?? '',
      pending: true,
      replySent: false,
      createdAt: event.at || new Date().toISOString(),
    };
    set((s) => ({ outOfStockPrompts: [prompt, ...s.outOfStockPrompts] }));
  },

  /* ---------------- settings ---------------- */

  updateAppSettings: (patch) => {
    set((s) => ({ appSettings: { ...s.appSettings, ...patch } }));
  },

  resetWholesalerData: () => {
    set({ ...seedWholesalerSlice(), hydrated: true });
  },

  pushToast: (input, kind) => {
    const spec =
      typeof input === 'string'
        ? { title: input, kind: kind ?? ('info' as ToastKind) }
        : {
            title: input.title,
            body: input.body,
            kind: input.kind ?? kind ?? ('info' as ToastKind),
          };
    const toast = { id: uid(), ...spec };

    // Delegate to the canonical toast queue so both domains share one region.
    useWorkOSStore.getState().pushToast({
      kind: toast.kind,
      title: toast.title,
      body: toast.body,
    });
    return toast;
  },
}));

/* ------------------------------------------------------------------ */
/* Hydration & persistence                                             */
/* ------------------------------------------------------------------ */

/**
 * Lazily rehydrates from localStorage and keeps the slice persisted.
 *
 * Mounted once from `App` so the textile domain survives reloads just like the
 * project domain.
 *
 * ## Why this takes the uid
 *
 * This effect used to have empty dependencies and ran on first paint. That is before
 * `AuthProvider` learns who is signed in, so `storageKey()` - which resolves through
 * `scopedKey()` - returned the UNSCOPED base key. Two consequences:
 *
 *   1. The read loaded the shared bucket, not this account's, so a second operator on
 *      the machine saw the first operator's stock and contacts.
 *   2. The write subscriber resolves the key fresh on every mutation, so the first
 *      edit after sign-in persisted that shared state OVER the signed-in account's
 *      real records. Data loss, not just leakage.
 *
 * Taking the uid and using it as a dependency makes hydration re-run per account, which
 * is what the guarantee in `storageScope.ts` actually requires.
 */
export function useWholesalerPersistence(uid?: string | null): void {
  useEffect(() => {
    // Nothing is attributed to an account yet. Reading now would hit the shared
    // bucket, and writing now would seed the next account with it.
    if (!uid) return;

    // Rehydrate for THIS account.
    let parsed: Partial<WorkOSState> | null = null;
    let hadStored = false;
    try {
      // First sign-in on this machine claims any pre-sign-in data, which
      // has no account attribution. No-op once the account has its own bucket.
      adoptLegacyState('workos-wholesaler::v1');

      const raw = window.localStorage.getItem(storageKey());
      if (raw) {
        hadStored = true;
        parsed = JSON.parse(raw) as Partial<WorkOSState>;
      }
    } catch {
      parsed = null;
    }

    if (parsed && Array.isArray(parsed.stockItems)) {
      useWorkOSWholesalerStore.setState({ ...parsed, hydrated: true });
    } else {
      // First run: load the demo catalogue so the screens have real content.
      useWorkOSWholesalerStore.setState({
        ...seedWholesalerSlice(),
        // Keep any user-added stock from the in-memory seed.
        stockItems: useWorkOSWholesalerStore.getState().stockItems.length
          ? useWorkOSWholesalerStore.getState().stockItems
          : seedWholesalerSlice().stockItems,
        hydrated: true,
      });
    }

    // Then persist on every change.
    const unsubscribe = useWorkOSWholesalerStore.subscribe((state) => {
      try {
        const { hydrated: _hydrated, ...rest } = state;
        window.localStorage.setItem(storageKey(), JSON.stringify(rest));
      } catch {
        /* storage unavailable — in-memory state remains authoritative */
      }
    });

    // Report whether this account started from disk, for diagnostics. Accurate now
    // that hydration is per-account: previously this fired on every app start because
    // it always read the empty shared bucket.
    if (!hadStored) {
      // eslint-disable-next-line no-console
      console.info('[workos] no stored data for this account — seeded the demo catalogue');
    }

    return unsubscribe;
    // `uid` is the dependency that matters: hydration must re-run per account, and
    // must not run at all while signed out.
  }, [uid]);
}

/**
 * Restores a snapshot previously written by "Save everything now".
 *
 * Mirrors the persistence contract above: the snapshot's `savedAt` is dropped,
 * the value is written to localStorage *and* applied to the live store, and the
 * result is reported rather than assumed. Without this the Settings "Load"
 * button reset to the demo seed and reported success, which destroyed whatever
 * the operator actually had.
 *
 * `hydrated` is forced true so the rehydration effect does not immediately
 * overwrite the value we just wrote with the pre-restore state.
 */
export function restoreWholesalerSnapshot(snapshot: Record<string, unknown>): boolean {
  if (typeof window === 'undefined') return false;
  const arrayKeys = [
    'stockItems',
    'stockChangeLogs',
    'audienceContacts',
    'audienceLists',
    'whatsappCampaigns',
    'whatsappMessageLogs',
    'messageTemplates',
    'aiProviders',
    'aiChatSessions',
    'automationRules',
    'automationLogs',
    'outOfStockPrompts',
    'localAuditLogs',
    'restockEntries',
  ] as const;
  if (arrayKeys.some((key) => snapshot[key] !== undefined && !Array.isArray(snapshot[key]))) {
    return false;
  }
  const isPlainObject = (v: unknown): v is Record<string, unknown> =>
    typeof v === 'object' && v !== null && !Array.isArray(v);

  // Settings now backs up two non-array slices as well. Validating only arrays
  // and appSettings let a malformed whatsappSession or activeAiChatId through
  // and straight into the store, where components read fields off them. A
  // corrupt snapshot must be refused whole, not half-validated.
  for (const key of ['appSettings', 'whatsappSession'] as const) {
    if (snapshot[key] !== undefined && !isPlainObject(snapshot[key])) return false;
  }
  if (
    snapshot.activeAiChatId !== undefined &&
    snapshot.activeAiChatId !== null &&
    typeof snapshot.activeAiChatId !== 'string'
  ) {
    return false;
  }

  const { savedAt: _savedAt, hydrated: _hydrated, ...rest } = snapshot;

  let wrote = false;
  try {
    window.localStorage.setItem(storageKey(), JSON.stringify(rest));
    wrote = true;
  } catch {
    /* storage unavailable — still apply in memory so the operator sees it */
  }

  useWorkOSWholesalerStore.setState({ ...(rest as Partial<WorkOSState>), hydrated: true });
  return wrote;
}
