export type WhatsAppConnectionState =
  | 'disconnected'
  | 'connecting'
  | 'connected'
  | 'qr_ready'
  | 'error';

export interface WhatsAppSession {
  id: string;
  status: WhatsAppConnectionState;
  qrCode?: string;
  connectedAt?: string;
  disconnectedAt?: string;
  userId?: string;
  platform?: string;
  lastError?: string;
}

export type CampaignStatus =
  | 'draft'
  | 'scheduled'
  | 'running'
  | 'paused'
  | 'completed'
  | 'cancelled'
  | 'failed';

export type ContactChannel = 'whatsapp';

export interface AudienceContact {
  id: string;
  name: string;
  phone: string;
  tags: string[];
  projectId?: string;
  notes?: string;
  blocked: boolean;
  /** WhatsApp marketing consent. False by default — no message may be sent
   *  to a contact who has not explicitly opted in. WhatsApp's policy treats
    *  unsolicited bulk messaging as a ban-worthy offence, so this is enforced
    *  at every send path, not just advisory text. */
  optedIn: boolean;
  /** ISO timestamp when the contact explicitly opted out. Set when the
   *  contact replies STOP / UNSUBSCRIBE, or when the operator manually
   *  opts them out. Takes precedence over optedIn. */
  optedOutAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface AudienceList {
  id: string;
  name: string;
  description?: string;
  contactIds: string[];
  tags: string[];
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface MessageTemplate {
  id: string;
  name: string;
  content: string;
  variables: string[];
  category: 'promotional' | 'transactional' | 'followup' | 'auto_reply';
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CampaignRecipient {
  contactId: string;
  phone: string;
  name: string;
  status:
    | 'pending'
    | 'sent'
    | 'delivered'
    | 'read'
    | 'failed'
    | 'skipped';
  error?: string;
  sentAt?: string;
  messageId?: string;
  retries: number;
}

export interface WhatsAppCampaign {
  id: string;
  name: string;
  projectId?: string;
  audienceListId?: string;
  recipientIds?: string[];
  useAll: boolean;
  templateId?: string;
  message: string;
  status: CampaignStatus;
  scheduledAt?: string;
  startedAt?: string;
  completedAt?: string;
  total: number;
  sent: number;
  failed: number;
  skipped: number;
  throttleMs: number;
  maxRetries: number;
  dryRun: boolean;
  notes?: string;
  createdAt: string;
  updatedAt: string;
  recipients: CampaignRecipient[];
}

export interface WhatsAppMessageLog {
  id: string;
  direction: 'outbound' | 'inbound';
  campaignId?: string;
  chatId?: string;
  phone: string;
  name?: string;
  body: string;
  status: 'sent' | 'delivered' | 'read' | 'failed' | 'received';
  error?: string;
  messageId?: string;
  mediaType?: 'none' | 'image' | 'video' | 'document' | 'audio';
  mediaPath?: string;
  createdAt: string;
}
