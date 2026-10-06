export type MatchType = 'exact' | 'contains' | 'startsWith' | 'endsWith' | 'regex' | 'intent';

export type AutoReplyAction =
  | 'reply_text'
  | 'reply_ai'
  | 'reply_template'
  | 'ask_operator'
  | 'ignore'
  | 'flag';

export type OutOfStockActionChoice = 'reply_not_available' | 'notify_owner_purchase';

export interface AutomationRule {
  id: string;
  name: string;
  enabled: boolean;
  priority: number;
  scope: 'all' | 'whatsapp_chats' | 'selected_chats' | 'audience_tags';
  chatIds?: string[];
  tags?: string[];
  matchType: MatchType;
  matchValue: string;
  matchCaseSensitive: boolean;
  requiresQuestionMark: boolean;
  minConfidence?: number;
  conditions: {
    stockItemId?: string;
    stockMustBeOutOfStock?: boolean;
  };
  action: AutoReplyAction;
  replyText?: string;
  templateId?: string;
  aiProviderId?: string;
  aiModel?: string;
  aiPromptTemplate?: string;
  outOfStockPrompt: boolean;
  outOfStockDefault?: OutOfStockActionChoice;
  debounceMs: number;
  cooldownHours: number;
  maxPerChatPerDay: number;
  applyOncePerContact?: boolean;
  logActions: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface AutomationLog {
  id: string;
  ruleId: string;
  ruleName: string;
  chatId: string;
  phone: string;
  incoming: string;
  matched: boolean;
  action: AutoReplyAction;
  outgoing?: string;
  aiUsed: boolean;
  aiProviderId?: string;
  model?: string;
  stockItemId?: string;
  stockOutOfStock: boolean;
  operatorPrompted: boolean;
  operatorChoice?: OutOfStockActionChoice;
  operatorNote?: string;
  processedAt: string;
  createdAt: string;
}

export interface OutOfStockPromptEvent {
  id: string;
  chatId: string;
  phone: string;
  stockItemId: string;
  stockItemName: string;
  incomingMessage: string;
  ruleId: string;
  pending: boolean;
  choice?: OutOfStockActionChoice;
  decidedAt?: string;
  decidedBy?: string;
  /** Free-text note captured alongside the operator's decision. */
  operatorNote?: string;
  replySent: boolean;
  createdAt: string;
}
