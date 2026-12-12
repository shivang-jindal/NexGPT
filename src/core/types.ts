/**
 * Domain model for NexGPT Operations.
 *
 * Every durable record carries a workspace id so data can be exported, deleted
 * or restored per customer. Nothing here assumes a network connection.
 */

export const SCHEMA_VERSION = 1
export const BACKUP_FORMAT = 'nexgpt.operations.backup'

export type NetworkMode = 'local-only' | 'opt-in'
export type Role = 'owner' | 'co-owner' | 'salesperson' | 'stock-operator'
export type ApprovalAction = 'send-message' | 'adjust-stock' | 'delete-record' | 'export-data' | 'change-policy'
export type ApprovalTier = 'auto' | 'review' | 'dual'
export type AuditSource = 'local' | 'provider' | 'sync' | 'restore'

export interface ApprovalPolicy {
  tiers: Record<ApprovalAction, ApprovalTier>
}

export interface Workspace {
  id: string
  name: string
  createdAt: number
}

export interface Actor {
  id: string
  workspaceId: string
  name: string
  role: Role
  createdAt: number
}

export interface Customer {
  id: string
  workspaceId: string
  name: string
  contact: string
  note: string
  createdAt: number
}

export interface StockItem {
  id: string
  workspaceId: string
  sku: string
  name: string
  quantity: number
  reorderLevel: number
  updatedAt: number
}

export type CaptureKind = 'message' | 'screenshot' | 'low-stock'

export interface Capture {
  id: string
  workspaceId: string
  kind: CaptureKind
  source: string
  content: string
  /** Metadata only. Raw screenshot bytes are never stored by the demo core. */
  attachment?: { name: string; mimeType: string; size: number }
  capturedAt: number
  capturedBy: string
}

export type TaskStatus = 'open' | 'in-review' | 'approved' | 'done' | 'blocked'

export interface Task {
  id: string
  workspaceId: string
  title: string
  detail: string
  ownerId: string
  status: TaskStatus
  sourceCaptureId?: string
  stockItemId?: string
  /** Stable key that prevents the same exception task being created twice. */
  dedupeKey?: string
  createdAt: number
  updatedAt: number
  dueAt?: number
}

export type DraftStatus = 'draft' | 'approved' | 'sent' | 'queued' | 'failed' | 'blocked'

export interface Draft {
  id: string
  workspaceId: string
  taskId?: string
  customerId?: string
  channel: 'whatsapp' | 'click-to-chat' | 'internal'
  to: string
  body: string
  status: DraftStatus
  /** Fields required for any consequential send. */
  idempotencyKey: string
  createdAt: number
  updatedAt: number
}

export type ApprovalStatus = 'pending' | 'approved' | 'rejected' | 'executed'

export interface ApprovalRequest {
  id: string
  workspaceId: string
  action: ApprovalAction
  targetId: string
  requestedBy: string
  createdAt: number
  status: ApprovalStatus
  approvals: string[]
  /** Parameters and policy tier captured at request time; never re-read at execution. */
  payload?: Record<string, unknown>
  resolvedAt?: number
  executedAt?: number
}

export type DeliveryStatus =
  | 'sent'
  | 'queued'
  | 'manual-step-required'
  | 'failed'
  | 'blocked'

export interface DeliveryRecord {
  idempotencyKey: string
  workspaceId: string
  draftId: string
  status: DeliveryStatus
  provider: string
  /** True means no real external side effect happened. */
  demo: boolean
  detail: string
  at: number
  duplicate: boolean
}

export interface AuditEntry {
  seq: number
  workspaceId: string
  at: number
  actorId: string
  action: string
  targetType: string
  targetId: string
  detail: string
  before?: unknown
  after?: unknown
  source: AuditSource
}

export interface Settings {
  networkMode: NetworkMode
  policy: ApprovalPolicy
}

export interface SessionState {
  lastMessagingProvider: string | null
  lastAiProvider: string | null
  outboundBlockedCount: number
}

export interface AppData {
  schemaVersion: number
  workspaces: Workspace[]
  actors: Actor[]
  customers: Customer[]
  stock: StockItem[]
  captures: Capture[]
  tasks: Task[]
  drafts: Draft[]
  approvals: ApprovalRequest[]
  deliveries: DeliveryRecord[]
  audit: AuditEntry[]
  settings: Settings
  session: SessionState
}

export interface BackupDocument {
  format: typeof BACKUP_FORMAT
  schemaVersion: number
  exportedAt: number
  source: string
  domains: string[]
  data: AppData
  checksum: string
}

export function clone<T>(value: T): T {
  return structuredClone(value)
}

export function emptyAppData(): AppData {
  return {
    schemaVersion: SCHEMA_VERSION,
    workspaces: [],
    actors: [],
    customers: [],
    stock: [],
    captures: [],
    tasks: [],
    drafts: [],
    approvals: [],
    deliveries: [],
    audit: [],
    settings: {
      networkMode: 'local-only',
      policy: {
        tiers: {
          'send-message': 'review',
          'adjust-stock': 'review',
          'delete-record': 'dual',
          'export-data': 'auto',
          'change-policy': 'dual',
        },
      },
    },
    session: {
      lastMessagingProvider: null,
      lastAiProvider: null,
      outboundBlockedCount: 0,
    },
  }
}
