/**
 * Compiles the operator's automation rules into rules the WhatsApp engine can
 * actually run.
 *
 * The two models are deliberately different. The local rule model can imagine
 * AI replies and operator hand-offs because the app could host them; the
 * sidecar engine can only match text and send a fixed reply. Rather than
 * pretending, this compiler delivers what is deliverable and reports every
 * rule it cannot, with a reason the UI shows next to the rule.
 *
 * Pure: no store, no network. Tested in scripts/test-automation.mjs.
 */
import type { AutomationRule, MessageTemplate, StockItem } from '@/shared/types';

export type EngineMatchType = 'contains' | 'exact' | 'startsWith' | 'endsWith' | 'intent';

export interface EngineRule {
  id: string;
  name: string;
  matchType: EngineMatchType;
  matchText: string;
  matchMedia: boolean;
  catchAll: boolean;
  /** Fixed reply text. Empty when the rule only asks for a human. */
  reply: string;
  enabled: boolean;
  cooldownMs: number;
  /** Pauses for a human instead of replying. */
  promptOperator: boolean;
  stockItemId?: string;
  stockItemName?: string;
}

export interface SkippedRule {
  ruleId: string;
  name: string;
  reason: string;
}

export interface CompileResult {
  /** Deliverable rules, in the order the engine should try them. */
  rules: EngineRule[];
  skipped: SkippedRule[];
}

export interface CompileInput {
  rules: AutomationRule[];
  templates: MessageTemplate[];
  stockItems: StockItem[];
}

/** Renders `{{var}}` as `{var}` so the engine's own placeholder fill can apply. */
export function toEngineTemplate(content: string): string {
  return content.replace(/\{\{\s*([\w.]+)\s*\}\}/g, '{$1}');
}

/**
 * Why a rule cannot run in the engine, or null when it can.
 *
 * Exported so the UI can badge a single rule without re-compiling every time
 * and without a second copy of these conditions.
 */
export function ruleDeliveryReason(rule: AutomationRule): string | null {
  if (rule.matchType === 'regex') {
    return 'Regex rules stay in the local tester: an unbounded pattern running inside the WhatsApp process can hang it.';
  }
  if (rule.action === 'reply_ai') {
    return 'AI replies need an AI provider; the WhatsApp engine only sends fixed text.';
  }
  if (rule.action === 'flag' || rule.action === 'ignore') {
    return 'This action only marks the message locally; the engine has nothing to do.';
  }
  if (rule.action === 'ask_operator') {
    // Deliverable as a prompt-only rule; no reply text is needed.
    return null;
  }
  if (!rule.replyText?.trim() && rule.action === 'reply_text') {
    return 'No reply text yet.';
  }
  return null;
}

/**
 * Maps the rules to engine rules, ordered by priority (lower first), then by
 * creation time so equal priorities are stable.
 */
export function compileAutomationRules({ rules, templates, stockItems }: CompileInput): CompileResult {
  const compiled: EngineRule[] = [];
  const skipped: SkippedRule[] = [];

  const ordered = [...rules].sort(
    (a, b) => a.priority - b.priority || a.createdAt.localeCompare(b.createdAt),
  );

  for (const rule of ordered) {
    const reason = ruleDeliveryReason(rule);
    if (reason) {
      skipped.push({ ruleId: rule.id, name: rule.name, reason });
      continue;
    }

    let reply = '';
    if (rule.action === 'reply_text') {
      reply = rule.replyText?.trim() ?? '';
    } else if (rule.action === 'reply_template') {
      const template = templates.find((t) => t.id === rule.templateId);
      if (!template) {
        skipped.push({ ruleId: rule.id, name: rule.name, reason: 'Template not found.' });
        continue;
      }
      reply = toEngineTemplate(template.content);
    }

    const promptOperator = rule.action === 'ask_operator' || rule.outOfStockPrompt;
    if (!reply && !promptOperator) {
      skipped.push({ ruleId: rule.id, name: rule.name, reason: 'No reply text yet.' });
      continue;
    }

    const watched = rule.conditions?.stockItemId
      ? stockItems.find((s) => s.id === rule.conditions.stockItemId)
      : undefined;

    compiled.push({
      id: rule.id,
      name: rule.name,
      matchType: rule.matchType === 'regex' ? 'contains' : rule.matchType,
      matchText: (rule.matchValue ?? '').trim(),
      matchMedia: false,
      // An intent rule with no keyword is intentionally broad; every other type
      // with no keyword matches nothing, so it must never become a catch-all.
      catchAll: false,
      reply,
      enabled: rule.enabled,
      cooldownMs: Math.max(60_000, Math.round((rule.cooldownHours || 1) * 3_600_000)),
      promptOperator,
      stockItemId: watched?.id ?? rule.conditions?.stockItemId,
      stockItemName: watched?.name,
    });
  }

  return { rules: compiled, skipped };
}
