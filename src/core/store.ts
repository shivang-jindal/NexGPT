/**
 * Local-first domain store.
 *
 * All mutations go through `transact`, which clones state, applies the change,
 * appends one append-only audit entry with before/after snapshots, persists and
 * notifies subscribers. There is deliberately no silent mutation path.
 */

import { ValidationError } from './errors'
import { newId } from './ids'
import { LocalStoragePersistence, type PersistenceAdapter } from './persistence'
import { systemClock, type Clock } from './time'
import {
  clone,
  emptyAppData,
  type Actor,
  type AppData,
  type ApprovalAction,
  type ApprovalRequest,
  type ApprovalTier,
  type AuditSource,
  type Capture,
  type CaptureKind,
  type Customer,
  type DeliveryRecord,
  type Draft,
  type DraftStatus,
  type NetworkMode,
  type Role,
  type StockItem,
  type Task,
  type TaskStatus,
  type Workspace,
} from './types'
import { validateAppData } from './validation'

interface TransactOptions<T> {
  actorId: string
  workspaceId: string
  action: string
  targetType: string
  targetId: string
  detail: string
  source?: AuditSource
  mutate: (draft: AppData) => T
}

export interface StoreOptions {
  persistence?: PersistenceAdapter
  clock?: Clock
}

export class OperationsStore {
  private data: AppData
  private readonly listeners = new Set<() => void>()
  private readonly persistence: PersistenceAdapter
  private readonly clock: Clock

  constructor(options: StoreOptions = {}) {
    this.persistence = options.persistence ?? new LocalStoragePersistence()
    this.clock = options.clock ?? systemClock
    const loaded = this.persistence.load()
    const report = loaded === null ? null : validateAppData(loaded)
    this.data = report?.ok ? clone(loaded as AppData) : emptyAppData()
  }

  getState(): Readonly<AppData> {
    return this.data
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  private emit(): void {
    for (const listener of this.listeners) listener()
  }

  private snapshot(data: AppData, type: string, id: string): unknown | undefined {
    const table: Record<string, Array<{ id: string }>> = {
      workspace: data.workspaces,
      actor: data.actors,
      customer: data.customers,
      stock: data.stock,
      capture: data.captures,
      task: data.tasks,
      draft: data.drafts,
      approval: data.approvals,
    }
    if (table[type]) return clone(table[type].find((item) => item.id === id))
    if (type === 'settings') return clone(data.settings)
    if (type === 'session') return clone(data.session)
    if (type === 'data') return clone(data)
    return undefined
  }

  private transact<T>(options: TransactOptions<T>): T {
    const draft = clone(this.data)
    const before = this.snapshot(this.data, options.targetType, options.targetId)
    const result = options.mutate(draft)
    const after = this.snapshot(draft, options.targetType, options.targetId)
    const seq = (draft.audit.at(-1)?.seq ?? 0) + 1
    draft.audit.push({
      seq,
      workspaceId: options.workspaceId,
      at: this.clock(),
      actorId: options.actorId,
      action: options.action,
      targetType: options.targetType,
      targetId: options.targetId,
      detail: options.detail,
      before,
      after,
      source: options.source ?? 'local',
    })
    // Persist before committing: if storage fails, live state must not change.
    this.persistence.save(draft)
    this.data = draft
    this.emit()
    // Never hand out a live reference into the store.
    return clone(result)
  }

  // ---- bootstrap / actors -------------------------------------------------

  createWorkspace(name: string, bootstrapActorId = 'system'): Workspace {
    const workspace: Workspace = {
      id: newId('ws'),
      name,
      createdAt: this.clock(),
    }
    this.transact({
      actorId: bootstrapActorId,
      workspaceId: workspace.id,
      action: 'workspace.created',
      targetType: 'workspace',
      targetId: workspace.id,
      detail: `Created workspace "${name}"`,
      mutate: (draft) => void draft.workspaces.push(workspace),
    })
    return workspace
  }

  addActor(workspaceId: string, name: string, role: Role, actorId: string): Actor {
    const actor: Actor = {
      id: newId('actor'),
      workspaceId,
      name,
      role,
      createdAt: this.clock(),
    }
    this.transact({
      actorId,
      workspaceId,
      action: 'actor.added',
      targetType: 'actor',
      targetId: actor.id,
      detail: `Added ${role} "${name}"`,
      mutate: (draft) => void draft.actors.push(actor),
    })
    return actor
  }

  // ---- records ------------------------------------------------------------

  addCustomer(workspaceId: string, name: string, contact: string, note: string, actorId: string): Customer {
    const customer: Customer = {
      id: newId('cust'),
      workspaceId,
      name,
      contact,
      note,
      createdAt: this.clock(),
    }
    this.transact({
      actorId,
      workspaceId,
      action: 'customer.created',
      targetType: 'customer',
      targetId: customer.id,
      detail: `Created customer "${name}"`,
      mutate: (draft) => void draft.customers.push(customer),
    })
    return customer
  }

  addStockItem(
    workspaceId: string,
    sku: string,
    name: string,
    quantity: number,
    reorderLevel: number,
    actorId: string,
  ): StockItem {
    const item: StockItem = {
      id: newId('stock'),
      workspaceId,
      sku,
      name,
      quantity,
      reorderLevel,
      updatedAt: this.clock(),
    }
    this.transact({
      actorId,
      workspaceId,
      action: 'stock.created',
      targetType: 'stock',
      targetId: item.id,
      detail: `Created stock item ${sku} (${name})`,
      mutate: (draft) => void draft.stock.push(item),
    })
    return item
  }

  adjustStock(workspaceId: string, itemId: string, delta: number, actorId: string): StockItem {
    let updated!: StockItem
    this.transact({
      actorId,
      workspaceId,
      action: 'stock.adjusted',
      targetType: 'stock',
      targetId: itemId,
      detail: `Adjusted stock by ${delta >= 0 ? '+' : ''}${delta}`,
      mutate: (draft) => {
        const item = draft.stock.find((candidate) => candidate.id === itemId)
        if (!item) throw new Error(`Stock item ${itemId} not found`)
        if (item.quantity + delta < 0) {
          throw new ValidationError(`Stock adjustment would make ${item.sku} negative`)
        }
        item.quantity += delta
        item.updatedAt = this.clock()
        updated = clone(item)
      },
    })
    return updated
  }

  capture(
    workspaceId: string,
    kind: CaptureKind,
    source: string,
    content: string,
    actorId: string,
    attachment?: Capture['attachment'],
  ): Capture {
    const entry: Capture = {
      id: newId('cap'),
      workspaceId,
      kind,
      source,
      content,
      attachment: attachment ? clone(attachment) : undefined,
      capturedAt: this.clock(),
      capturedBy: actorId,
    }
    this.transact({
      actorId,
      workspaceId,
      action: 'capture.recorded',
      targetType: 'capture',
      targetId: entry.id,
      detail: `Recorded ${kind} capture from ${source}`,
      mutate: (draft) => void draft.captures.push(entry),
    })
    return entry
  }

  createTask(
    workspaceId: string,
    title: string,
    detail: string,
    ownerId: string,
    actorId: string,
    options: { sourceCaptureId?: string; stockItemId?: string; dedupeKey?: string; dueAt?: number } = {},
  ): Task {
    const task: Task = {
      id: newId('task'),
      workspaceId,
      title,
      detail,
      ownerId,
      status: 'open',
      sourceCaptureId: options.sourceCaptureId,
      stockItemId: options.stockItemId,
      dedupeKey: options.dedupeKey,
      dueAt: options.dueAt,
      createdAt: this.clock(),
      updatedAt: this.clock(),
    }
    this.transact({
      actorId,
      workspaceId,
      action: 'task.created',
      targetType: 'task',
      targetId: task.id,
      detail: `Created task "${title}"`,
      mutate: (draft) => void draft.tasks.push(task),
    })
    return task
  }

  assignTask(workspaceId: string, taskId: string, ownerId: string, actorId: string): void {
    this.transact({
      actorId,
      workspaceId,
      action: 'task.assigned',
      targetType: 'task',
      targetId: taskId,
      detail: `Assigned task to ${ownerId}`,
      mutate: (draft) => {
        const task = draft.tasks.find((candidate) => candidate.id === taskId)
        if (!task) throw new Error(`Task ${taskId} not found`)
        task.ownerId = ownerId
        task.updatedAt = this.clock()
      },
    })
  }

  setTaskStatus(workspaceId: string, taskId: string, status: TaskStatus, actorId: string): void {
    this.transact({
      actorId,
      workspaceId,
      action: 'task.status-changed',
      targetType: 'task',
      targetId: taskId,
      detail: `Task status changed to ${status}`,
      mutate: (draft) => {
        const task = draft.tasks.find((candidate) => candidate.id === taskId)
        if (!task) throw new Error(`Task ${taskId} not found`)
        task.status = status
        task.updatedAt = this.clock()
      },
    })
  }

  createDraft(
    workspaceId: string,
    body: string,
    idempotencyKey: string,
    actorId: string,
    options: { taskId?: string; customerId?: string; channel?: Draft['channel']; to?: string } = {},
  ): Draft {
    const draftEntry: Draft = {
      id: newId('draft'),
      workspaceId,
      taskId: options.taskId,
      customerId: options.customerId,
      channel: options.channel ?? 'internal',
      to: options.to ?? '',
      body,
      status: 'draft',
      idempotencyKey,
      createdAt: this.clock(),
      updatedAt: this.clock(),
    }
    this.transact({
      actorId,
      workspaceId,
      action: 'draft.created',
      targetType: 'draft',
      targetId: draftEntry.id,
      detail: `Created ${draftEntry.channel} draft`,
      mutate: (draft) => void draft.drafts.push(draftEntry),
    })
    return draftEntry
  }

  setDraftStatus(workspaceId: string, draftId: string, status: DraftStatus, actorId: string, source: AuditSource = 'local'): void {
    this.transact({
      actorId,
      workspaceId,
      action: 'draft.status-changed',
      targetType: 'draft',
      targetId: draftId,
      detail: `Draft status changed to ${status}`,
      source,
      mutate: (draft) => {
        const entry = draft.drafts.find((candidate) => candidate.id === draftId)
        if (!entry) throw new Error(`Draft ${draftId} not found`)
        entry.status = status
        entry.updatedAt = this.clock()
      },
    })
  }

  // ---- approvals & delivery ----------------------------------------------

  createApproval(
    workspaceId: string,
    action: ApprovalAction,
    targetId: string,
    requestedBy: string,
    actorId: string,
    payload?: Record<string, unknown>,
  ): ApprovalRequest {
    const request: ApprovalRequest = {
      id: newId('appr'),
      workspaceId,
      action,
      targetId,
      requestedBy,
      createdAt: this.clock(),
      status: 'pending',
      approvals: [],
      payload: payload ? clone(payload) : undefined,
    }
    this.transact({
      actorId,
      workspaceId,
      action: 'approval.requested',
      targetType: 'approval',
      targetId: request.id,
      detail: `Approval requested for ${action} on ${targetId}`,
      mutate: (draft) => void draft.approvals.push(request),
    })
    return request
  }

  resolveApproval(
    workspaceId: string,
    requestId: string,
    approverId: string,
    approve: boolean,
    completed = false,
  ): ApprovalRequest {
    let resolved!: ApprovalRequest
    this.transact({
      actorId: approverId,
      workspaceId,
      action: approve ? 'approval.approved' : 'approval.rejected',
      targetType: 'approval',
      targetId: requestId,
      detail: approve ? `Approved by ${approverId}` : `Rejected by ${approverId}`,
      mutate: (draft) => {
        const request = draft.approvals.find((candidate) => candidate.id === requestId)
        if (!request) throw new Error(`Approval ${requestId} not found`)
        if (approve) {
          if (!request.approvals.includes(approverId)) request.approvals.push(approverId)
          if (completed) {
            request.status = 'approved'
            request.resolvedAt = this.clock()
          }
        } else {
          request.status = 'rejected'
          request.resolvedAt = this.clock()
        }
        resolved = clone(request)
      },
    })
    return resolved
  }

  markApprovalExecuted(workspaceId: string, requestId: string, actorId: string): void {
    this.transact({
      actorId,
      workspaceId,
      action: 'approval.executed',
      targetType: 'approval',
      targetId: requestId,
      detail: `Executed approval ${requestId}`,
      mutate: (draft) => {
        const request = draft.approvals.find((candidate) => candidate.id === requestId)
        if (!request) throw new Error(`Approval ${requestId} not found`)
        request.status = 'executed'
        request.executedAt = this.clock()
      },
    })
  }

  /** Records a failed/blocked attempt for evidence without burning the idempotency key. */
  recordAttempt(
    workspaceId: string,
    draftId: string,
    provider: string,
    detail: string,
    actorId: string,
  ): void {
    this.transact({
      actorId,
      workspaceId,
      action: 'delivery.attempted',
      targetType: 'draft',
      targetId: draftId,
      detail: `${provider}: ${detail}`,
      source: 'provider',
      mutate: () => undefined,
    })
  }

  recordDelivery(record: DeliveryRecord): { record: DeliveryRecord; duplicate: boolean } {
    const existing = this.data.deliveries.find((candidate) => candidate.idempotencyKey === record.idempotencyKey)
    if (existing) return { record: clone(existing), duplicate: true }
    const stored = clone(record)
    this.transact({
      actorId: 'system',
      workspaceId: record.workspaceId,
      action: 'delivery.recorded',
      targetType: 'draft',
      targetId: record.draftId,
      detail: `Delivery ${record.status} via ${record.provider}${record.demo ? ' (demo)' : ''}`,
      source: 'provider',
      mutate: (draft) => void draft.deliveries.push(stored),
    })
    return { record: clone(stored), duplicate: false }
  }

  deleteRecord(
    workspaceId: string,
    collection: 'customers' | 'stock' | 'captures' | 'tasks' | 'drafts',
    id: string,
    actorId: string,
  ): void {
    const singular: Record<typeof collection, string> = {
      customers: 'customer',
      stock: 'stock',
      captures: 'capture',
      tasks: 'task',
      drafts: 'draft',
    }
    this.transact({
      actorId,
      workspaceId,
      action: 'record.deleted',
      targetType: singular[collection],
      targetId: id,
      detail: `Deleted ${collection} record ${id}`,
      mutate: (draft) => {
        const table = draft[collection] as Array<{ id: string }>
        const index = table.findIndex((item) => item.id === id)
        if (index === -1) throw new Error(`${collection} record ${id} not found`)
        table.splice(index, 1)
      },
    })
  }

  // ---- settings & lifecycle ----------------------------------------------

  setNetworkMode(workspaceId: string, mode: NetworkMode, actorId: string): void {
    this.transact({
      actorId,
      workspaceId,
      action: 'settings.network-mode',
      targetType: 'settings',
      targetId: 'settings',
      detail: `Network mode set to ${mode}`,
      mutate: (draft) => void (draft.settings.networkMode = mode),
    })
  }

  setPolicyTier(workspaceId: string, action: ApprovalAction, tier: ApprovalTier, actorId: string): void {
    this.transact({
      actorId,
      workspaceId,
      action: 'settings.approval-tier',
      targetType: 'settings',
      targetId: 'settings',
      detail: `${action} now requires ${tier}`,
      mutate: (draft) => void (draft.settings.policy.tiers[action] = tier),
    })
  }

  incrementBlocked(workspaceId: string, provider: string): void {
    this.transact({
      actorId: 'system',
      workspaceId,
      action: 'network.blocked',
      targetType: 'session',
      targetId: 'session',
      detail: `Blocked network provider ${provider}`,
      mutate: (draft) => {
        draft.session.outboundBlockedCount += 1
        draft.session.lastMessagingProvider = provider
      },
    })
  }

  setLastMessagingProvider(workspaceId: string, provider: string): void {
    this.transact({
      actorId: 'system',
      workspaceId,
      action: 'messaging.provider-used',
      targetType: 'session',
      targetId: 'session',
      detail: `Messaging provider ${provider} used`,
      mutate: (draft) => void (draft.session.lastMessagingProvider = provider),
    })
  }

  setLastAiProvider(workspaceId: string, provider: string): void {
    this.transact({
      actorId: 'system',
      workspaceId,
      action: 'ai.provider-used',
      targetType: 'session',
      targetId: 'session',
      detail: `AI provider ${provider} used`,
      mutate: (draft) => void (draft.session.lastAiProvider = provider),
    })
  }

  replaceData(data: AppData, actorId: string, source: AuditSource = 'restore'): void {
    const next = clone(data)
    const preservedAuditEntries = next.audit.length
    this.transact({
      actorId,
      workspaceId: next.workspaces[0]?.id ?? 'unknown',
      action: 'data.restored',
      targetType: 'data',
      targetId: 'data',
      detail: `Restored ${next.customers.length} customers, preserving ${preservedAuditEntries} audit entries`,
      source,
      mutate: (draft) => {
        Object.assign(draft, next)
      },
    })
  }

  reset(): void {
    this.data = emptyAppData()
    this.persistence.clear()
    this.emit()
  }

  hydrate(data: AppData, actorId = 'system'): void {
    const report = validateAppData(data)
    if (!report.ok) throw new ValidationError(`Refused to hydrate invalid data: ${report.errors.join('; ')}`)
    this.replaceData(data, actorId, 'restore')
  }
}
