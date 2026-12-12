/**
 * Workflow orchestration for the primary NexGPT operation.
 *
 * The service is the only place that combines store mutations with approval,
 * network and provider boundaries. UI code calls this API instead of mutating
 * the store directly.
 */

import {
  approvalsNeeded,
  canApprove,
  canRequest,
  isSatisfied,
  latestApproval,
  tierFor,
  tierForRequest,
} from './approval'
import { backupToJson, createBackup, parseBackupJson, planRestore, type RestorePlan } from './backup'
import type { AIProvider, SuggestInput, SuggestResult } from './ai'
import { ApprovalRequiredError, NetworkDisabledError, NotFoundError, PermissionError, ValidationError } from './errors'
import { idempotencyKey, newId } from './ids'
import {
  adapterForChannel,
  DemoMessagingAdapter,
  ClickToChatAdapter,
  OfficialWhatsAppBoundary,
  type MessagingAdapter,
  type SendInput,
  type SendResult,
} from './messaging'
import { DeterministicDemoProvider } from './ai'
import { OperationsStore } from './store'
import { systemClock, type Clock } from './time'
import type {
  Actor,
  ApprovalAction,
  ApprovalRequest,
  AuditEntry,
  DeliveryStatus,
  Draft,
  Role,
  StockItem,
  Task,
} from './types'

export interface BootstrapNames {
  workspace: string
  owner: string
  coOwner?: string
  salesperson?: string
  stockOperator?: string
}

export interface BootstrapResult {
  workspaceId: string
  ownerId: string
  coOwnerId: string
  salespersonId: string
  stockOperatorId: string
}

export interface ServiceOptions {
  store?: OperationsStore
  clock?: Clock
  messaging?: MessagingAdapter[]
  ai?: AIProvider
}

export interface ExecutionResult {
  ok: boolean
  detail: string
  action?: string
  status?: DeliveryStatus
  provider?: string
  demo?: boolean
  duplicate?: boolean
}

const DRAFT_STATUS: Record<DeliveryStatus, Draft['status']> = {
  sent: 'sent',
  queued: 'queued',
  'manual-step-required': 'queued',
  failed: 'failed',
  blocked: 'blocked',
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

export class OperationsService {
  readonly store: OperationsStore
  readonly clock: Clock
  readonly messaging: MessagingAdapter[]
  readonly ai: AIProvider
  /** Synchronous lock so two parallel sends cannot both reach a provider. */
  private readonly inFlight = new Set<string>()

  constructor(options: ServiceOptions = {}) {
    this.store = options.store ?? new OperationsStore()
    this.clock = options.clock ?? systemClock
    this.messaging = options.messaging ?? [
      new DemoMessagingAdapter(),
      new ClickToChatAdapter(),
      new OfficialWhatsAppBoundary(),
    ]
    this.ai = options.ai ?? new DeterministicDemoProvider(this.clock)
  }

  // ---- context helpers ----------------------------------------------------

  private workspaceId(): string {
    const workspace = this.store.getState().workspaces[0]
    if (!workspace) throw new NotFoundError('Create a workspace first')
    return workspace.id
  }

  private actor(id: string): Actor {
    const actor = this.store.getState().actors.find((candidate) => candidate.id === id)
    if (!actor) throw new NotFoundError(`Actor ${id} not found`)
    return actor
  }

  private assertCanRequest(actorId: string, action: ApprovalAction): void {
    const actor = this.actor(actorId)
    if (!canRequest(actor.role, action)) {
      throw new PermissionError(`${actor.role} cannot request ${action}`)
    }
  }

  // ---- setup --------------------------------------------------------------

  bootstrap(names: BootstrapNames): BootstrapResult {
    const workspace = this.store.createWorkspace(names.workspace)
    const owner = this.store.addActor(workspace.id, names.owner, 'owner', 'system')
    const coOwner = this.store.addActor(workspace.id, names.coOwner ?? 'Co-owner', 'co-owner', owner.id)
    const salesperson = this.store.addActor(workspace.id, names.salesperson ?? 'Salesperson', 'salesperson', owner.id)
    const stockOperator = this.store.addActor(
      workspace.id,
      names.stockOperator ?? 'Stock operator',
      'stock-operator',
      owner.id,
    )
    return {
      workspaceId: workspace.id,
      ownerId: owner.id,
      coOwnerId: coOwner.id,
      salespersonId: salesperson.id,
      stockOperatorId: stockOperator.id,
    }
  }

  existingActors(): BootstrapResult | null {
    const state = this.store.getState()
    const workspace = state.workspaces[0]
    if (!workspace) return null
    const byRole = (role: Role) => state.actors.find((actor) => actor.workspaceId === workspace.id && actor.role === role)
    const owner = byRole('owner')
    const coOwner = byRole('co-owner')
    if (!owner || !coOwner) return null
    return {
      workspaceId: workspace.id,
      ownerId: owner.id,
      coOwnerId: coOwner.id,
      salespersonId: byRole('salesperson')?.id ?? owner.id,
      stockOperatorId: byRole('stock-operator')?.id ?? owner.id,
    }
  }

  seedDemo(): BootstrapResult {
    const existing = this.existingActors()
    if (existing) return existing

    const setup = this.bootstrap({
      workspace: 'Demo Wholesale',
      owner: 'Owner (demo)',
      coOwner: 'Co-owner (demo)',
      salesperson: 'Sales (demo)',
      stockOperator: 'Stock (demo)',
    })
    const { workspaceId, ownerId, salespersonId, stockOperatorId } = setup
    // A second approver makes dual-control deletion actually executable in the demo.
    this.store.addActor(workspaceId, 'Second co-owner (demo)', 'co-owner', ownerId)

    this.store.addCustomer(workspaceId, 'Shree Fabrics', 'demo@example.invalid', 'Repeat buyer', ownerId)
    this.store.addCustomer(workspaceId, 'City Tailors', 'demo2@example.invalid', 'Quote pending', salespersonId)
    this.store.addStockItem(workspaceId, 'FAB-1001', 'Cotton fabric', 40, 20, stockOperatorId)
    this.store.addStockItem(workspaceId, 'FAB-1002', 'Lining cloth', 8, 15, stockOperatorId)
    this.store.addStockItem(workspaceId, 'TRM-2001', 'Buttons, pack', 120, 40, stockOperatorId)

    const capture = this.store.capture(
      workspaceId,
      'message',
      'WhatsApp (synthetic)',
      'Need 20 metres of FAB-1001 by Friday. Is it available?',
      salespersonId,
    )
    this.store.createTask(
      workspaceId,
      'Reply to FAB-1001 availability question',
      'Confirm stock and send a quote after approval.',
      salespersonId,
      ownerId,
      { sourceCaptureId: capture.id },
    )
    // The exception-detection step is deliberately left for the operator/UI so
    // the de-duplicated workflow can be demonstrated, not pre-computed.
    return setup
  }

  // ---- capture & tasks ----------------------------------------------------

  recordCapture(
    kind: 'message' | 'screenshot' | 'low-stock',
    source: string,
    content: string,
    actorId: string,
    attachment?: { name: string; mimeType: string; size: number },
  ) {
    const workspaceId = this.workspaceId()
    // Captures are observations, not consequential actions: any known actor may
    // record one. This lets a stock operator log a low-stock event directly.
    this.actor(actorId)
    return this.store.capture(workspaceId, kind, source, content, actorId, attachment)
  }

  createTaskFromCapture(captureId: string, ownerId: string, actorId: string): Task {
    const workspaceId = this.workspaceId()
    const capture = this.store.getState().captures.find((item) => item.id === captureId)
    if (!capture) throw new NotFoundError(`Capture ${captureId} not found`)
    return this.store.createTask(
      workspaceId,
      `Follow up: ${capture.content.slice(0, 60)}`,
      `Source: ${capture.source}. ${capture.content}`,
      ownerId,
      actorId,
      { sourceCaptureId: capture.id },
    )
  }

  detectExceptions(actorId: string): Task[] {
    const state = this.store.getState()
    const workspaceId = this.workspaceId()
    const operator =
      state.actors.find((actor) => actor.workspaceId === workspaceId && actor.role === 'stock-operator') ??
      this.actor(actorId)
    const created: Task[] = []

    // A cleared condition closes its old exception task, so a later stockout is
    // a new incident rather than being suppressed forever by a stale marker.
    for (const task of state.tasks) {
      if (!task.dedupeKey?.startsWith('low-stock:')) continue
      if (task.status !== 'open' && task.status !== 'in-review') continue
      const item = state.stock.find((candidate) => candidate.id === task.stockItemId)
      if (item && item.quantity > item.reorderLevel) {
        this.store.setTaskStatus(workspaceId, task.id, 'done', actorId)
      }
    }

    for (const item of state.stock) {
      if (item.quantity > item.reorderLevel) continue
      const dedupeKey = `low-stock:${item.id}`
      const active = this.store.getState().tasks.some(
        (task) =>
          task.dedupeKey === dedupeKey &&
          (task.status === 'open' || task.status === 'in-review' || task.status === 'approved'),
      )
      if (active) continue
      const capture = this.store.capture(
        workspaceId,
        'low-stock',
        'stock-check',
        `${item.sku} is at ${item.quantity}; reorder level is ${item.reorderLevel}.`,
        actorId,
      )
      created.push(
        this.store.createTask(
          workspaceId,
          `Reorder ${item.sku}`,
          `Quantity ${item.quantity} is at or below reorder level ${item.reorderLevel}.`,
          operator.id,
          actorId,
          { stockItemId: item.id, sourceCaptureId: capture.id, dedupeKey },
        ),
      )
    }
    return created
  }

  setTaskStatus(taskId: string, status: Task['status'], actorId: string): void {
    this.store.setTaskStatus(this.workspaceId(), taskId, status, actorId)
  }

  assignTask(taskId: string, ownerId: string, actorId: string): void {
    this.store.assignTask(this.workspaceId(), taskId, ownerId, actorId)
  }

  lowStockItems(): StockItem[] {
    const workspaceId = this.workspaceId()
    return this.store.getState().stock.filter(
      (item) => item.workspaceId === workspaceId && item.quantity <= item.reorderLevel,
    )
  }

  // ---- AI-assisted drafts -------------------------------------------------

  async suggestReply(input: SuggestInput, _actorId: string): Promise<SuggestResult> {
    const workspaceId = this.workspaceId()
    const mode = this.store.getState().settings.networkMode
    try {
      const result = await this.ai.suggest(input, mode)
      this.store.setLastAiProvider(workspaceId, result.provider)
      return result
    } catch (error) {
      if (error instanceof NetworkDisabledError) {
        this.store.incrementBlocked(workspaceId, this.ai.name)
      }
      throw error
    }
  }

  async createDraftFromSuggestion(
    input: SuggestInput,
    actorId: string,
    options: { customerId?: string; taskId?: string; channel?: Draft['channel']; to?: string } = {},
  ): Promise<{ draft: Draft; suggestion: SuggestResult }> {
    const workspaceId = this.workspaceId()
    const suggestion = await this.suggestReply(input, actorId)
    const key = idempotencyKey('send', workspaceId, newId('op'))
    const draft = this.store.createDraft(workspaceId, suggestion.text, key, actorId, options)
    return { draft, suggestion }
  }

  // ---- approvals ----------------------------------------------------------

  requestApproval(
    action: ApprovalAction,
    targetId: string,
    requestedBy: string,
    actorId: string,
    payload?: Record<string, unknown>,
  ): { request: ApprovalRequest | null; tier: string } {
    const workspaceId = this.workspaceId()
    this.assertCanRequest(requestedBy, action)
    const tier = tierFor(this.store.getState().settings.policy, action)
    if (tier === 'auto') return { request: null, tier }
    const existing = this.store.getState().approvals.find(
      (candidate) =>
        candidate.workspaceId === workspaceId &&
        candidate.action === action &&
        candidate.targetId === targetId &&
        candidate.status === 'pending',
    )
    if (existing) return { request: existing, tier }
    // Freeze the policy tier with the request so a later settings change cannot
    // retroactively downgrade the control this action was approved under.
    const request = this.store.createApproval(workspaceId, action, targetId, requestedBy, actorId, {
      ...(payload ?? {}),
      policyTier: tier,
    })
    return { request, tier }
  }

  approve(requestId: string, approverId: string, _actorId: string): { request: ApprovalRequest; satisfied: boolean } {
    const workspaceId = this.workspaceId()
    const approver = this.actor(approverId)
    if (!canApprove(approver)) throw new PermissionError(`${approver.role} cannot approve actions`)
    const request = this.findApproval(requestId)
    if (request.status !== 'pending') throw new ValidationError('This approval is already resolved')
    if (request.requestedBy === approverId) throw new PermissionError('You cannot approve your own request')
    const needed = approvalsNeeded(tierForRequest(request, this.store.getState().settings.policy))
    const completed = !request.approvals.includes(approverId) && request.approvals.length + 1 >= needed
    const resolved = this.store.resolveApproval(workspaceId, requestId, approverId, true, completed)
    return { request: resolved, satisfied: isSatisfied(resolved, this.store.getState().settings.policy) }
  }

  reject(requestId: string, approverId: string, _actorId: string): ApprovalRequest {
    const workspaceId = this.workspaceId()
    const approver = this.actor(approverId)
    if (!canApprove(approver)) throw new PermissionError(`${approver.role} cannot reject actions`)
    const request = this.findApproval(requestId)
    if (request.status !== 'pending') throw new ValidationError('This approval is already resolved')
    return this.store.resolveApproval(workspaceId, requestId, approverId, false)
  }

  /** Pending requests plus satisfied ones still waiting to be executed. */
  pendingApprovals(): ApprovalRequest[] {
    const workspaceId = this.workspaceId()
    return this.store.getState().approvals.filter(
      (request) =>
        request.workspaceId === workspaceId &&
        (request.status === 'pending' || (request.status === 'approved' && !request.executedAt)),
    )
  }

  private findApproval(requestId: string): ApprovalRequest {
    const request = this.store.getState().approvals.find((candidate) => candidate.id === requestId)
    if (!request) throw new NotFoundError(`Approval ${requestId} not found`)
    return request
  }

  // ---- execution ----------------------------------------------------------

  private requireApproved(action: ApprovalAction, targetId: string): ApprovalRequest | null {
    const policy = this.store.getState().settings.policy
    const request = latestApproval(this.store.getState().approvals, action, targetId)
    if (!request) {
      if (tierFor(policy, action) === 'auto') return null
      throw new ApprovalRequiredError('')
    }
    // Judge against the tier captured on the request, never the current policy.
    if (!isSatisfied(request, policy)) throw new ApprovalRequiredError(request.id)
    if (request.status === 'executed') throw new ValidationError('This approval has already been executed')
    return request
  }

  private assertCanExecute(actorId: string): void {
    const actor = this.actor(actorId)
    if (!canApprove(actor)) throw new PermissionError(`${actor.role} cannot execute approved actions`)
  }

  async executeApproval(requestId: string, actorId: string): Promise<ExecutionResult> {
    const request = this.findApproval(requestId)
    this.assertCanExecute(actorId)
    if (request.status === 'executed') throw new ValidationError('This approval has already been executed')
    if (request.status === 'rejected') throw new ValidationError('This approval was rejected')
    if (!isSatisfied(request, this.store.getState().settings.policy)) {
      throw new ApprovalRequiredError(request.id)
    }
    const payload = request.payload ?? {}
    let result: ExecutionResult
    switch (request.action) {
      case 'send-message': {
        const delivery = await this.sendDraft(request.targetId, actorId)
        result = {
          ok: delivery.status !== 'failed' && delivery.status !== 'blocked',
          detail: delivery.detail,
          action: request.action,
          status: delivery.status,
          provider: delivery.provider,
          demo: delivery.demo,
          duplicate: delivery.duplicate,
        }
        break
      }
      case 'adjust-stock': {
        const delta = Number(payload.delta)
        if (!Number.isFinite(delta)) throw new ValidationError('Approved stock adjustment has no valid delta')
        this.store.adjustStock(request.workspaceId, request.targetId, delta, actorId)
        result = { ok: true, detail: `Stock adjusted by ${delta}`, action: request.action }
        break
      }
      case 'delete-record': {
        const collection = payload.collection as 'customers' | 'stock' | 'captures' | 'tasks' | 'drafts' | undefined
        if (!collection) throw new ValidationError('Approved deletion has no collection')
        this.store.deleteRecord(request.workspaceId, collection, request.targetId, actorId)
        result = { ok: true, detail: `Deleted ${collection} record`, action: request.action }
        break
      }
      case 'change-policy': {
        const action = payload.action as ApprovalAction | undefined
        const tier = payload.tier as 'auto' | 'review' | 'dual' | undefined
        if (!action || !tier) throw new ValidationError('Approved policy change is incomplete')
        this.applyPolicyTier(action, tier, actorId)
        result = { ok: true, detail: `${action} now requires ${tier}`, action: request.action }
        break
      }
      case 'export-data':
        result = { ok: true, detail: 'Export is allowed under the current policy', action: request.action }
    }
    if (result.ok) this.store.markApprovalExecuted(request.workspaceId, request.id, actorId)
    return result
  }

  async sendDraft(draftId: string, actorId: string) {
    const workspaceId = this.workspaceId()
    const draft = this.store.getState().drafts.find((candidate) => candidate.id === draftId)
    if (!draft) throw new NotFoundError(`Draft ${draftId} not found`)
    this.assertCanRequest(actorId, 'send-message')
    const approval = this.requireApproved('send-message', draftId)
    const key = draft.idempotencyKey

    if (this.inFlight.has(key)) throw new ValidationError('A delivery is already in progress for this draft')
    const existing = this.store.getState().deliveries.find((candidate) => candidate.idempotencyKey === key)
    if (existing) return { ...existing, duplicate: true }

    // Use the values frozen at approval time, not a draft that may have changed.
    const payload = approval?.payload ?? {}
    const body = typeof payload.body === 'string' ? payload.body : draft.body
    const to = typeof payload.to === 'string' ? payload.to : draft.to
    const channel = (typeof payload.channel === 'string' ? payload.channel : draft.channel) as Draft['channel']

    this.inFlight.add(key)
    try {
      // Mark in-flight synchronously so a second click cannot pass the check.
      this.store.setDraftStatus(workspaceId, draftId, 'queued', actorId, 'provider')
      const adapter = adapterForChannel(channel, this.messaging)
      const input: SendInput = { draftId, workspaceId, to, body, channel, idempotencyKey: key }
      const mode = this.store.getState().settings.networkMode
      let result: SendResult
      try {
        result = await adapter.send(input, mode)
      } catch (error) {
        if (error instanceof NetworkDisabledError) {
          this.store.incrementBlocked(workspaceId, adapter.name)
        }
        this.store.recordAttempt(workspaceId, draftId, adapter.name, messageOf(error), actorId)
        this.store.setDraftStatus(workspaceId, draftId, 'blocked', actorId, 'provider')
        throw error
      }

      const terminal = result.status === 'sent' || result.status === 'queued' || result.status === 'manual-step-required'
      if (!terminal) {
        // A transient failure must not burn the idempotency key: allow a retry.
        this.store.recordAttempt(workspaceId, draftId, result.provider, result.detail, actorId)
        this.store.setDraftStatus(workspaceId, draftId, DRAFT_STATUS[result.status], actorId, 'provider')
        return {
          idempotencyKey: key,
          workspaceId,
          draftId,
          status: result.status,
          provider: result.provider,
          demo: result.demo,
          detail: result.detail,
          at: this.clock(),
          duplicate: false,
        }
      }

      const recorded = this.store.recordDelivery({
        idempotencyKey: key,
        workspaceId,
        draftId,
        status: result.status,
        provider: result.provider,
        demo: result.demo,
        detail: result.detail,
        at: this.clock(),
        duplicate: false,
      })
      this.store.setLastMessagingProvider(workspaceId, result.provider)
      this.store.setDraftStatus(workspaceId, draftId, DRAFT_STATUS[result.status], actorId, 'provider')
      return recorded.record
    } finally {
      this.inFlight.delete(key)
    }
  }

  // ---- evidence, settings, backup ----------------------------------------

  timeline(targetId?: string): AuditEntry[] {
    return this.store
      .getState()
      .audit.filter((entry) => (targetId ? entry.targetId === targetId : true))
      .sort((a, b) => a.seq - b.seq)
  }

  securitySummary() {
    const state = this.store.getState()
    return {
      mode: state.settings.networkMode,
      blockedAttempts: state.session.outboundBlockedCount,
      adapters: this.messaging.map((adapter) => `${adapter.name}${adapter.network ? ' (network)' : ' (offline)'}`),
      aiProvider: this.ai.name,
      configuredCredentials: false,
    }
  }

  private assertCanManageSettings(actorId: string): void {
    if (this.actor(actorId).role !== 'owner') {
      throw new PermissionError('Only the workspace owner can change security settings')
    }
  }

  setNetworkMode(mode: 'local-only' | 'opt-in', actorId: string): void {
    this.assertCanManageSettings(actorId)
    this.store.setNetworkMode(this.workspaceId(), mode, actorId)
  }

  /** Policy changes are owner-requested and dual-approved; they are never direct. */
  requestPolicyChange(
    action: ApprovalAction,
    tier: 'auto' | 'review' | 'dual',
    actorId: string,
  ): { request: ApprovalRequest | null } {
    this.assertCanManageSettings(actorId)
    return this.requestApproval('change-policy', `policy:${action}`, actorId, actorId, {
      action,
      tier,
      policyTier: tierFor(this.store.getState().settings.policy, 'change-policy'),
    })
  }

  /** Internal application point, called only by executeApproval after approval. */
  private applyPolicyTier(
    action: ApprovalAction,
    tier: 'auto' | 'review' | 'dual',
    actorId: string,
  ): void {
    this.store.setPolicyTier(this.workspaceId(), action, tier, actorId)
  }

  exportBackup(actorId: string): string {
    const workspaceId = this.workspaceId()
    this.assertCanRequest(actorId, 'export-data')
    return backupToJson(createBackup(this.store.getState(), workspaceId, this.clock))
  }

  restoreFromJson(text: string, actorId: string, apply: boolean): RestorePlan {
    const document = parseBackupJson(text)
    const plan = planRestore(this.store.getState(), document)
    if (apply && plan.ok && plan.replaces) {
      this.store.replaceData(plan.replaces, actorId)
    }
    return plan
  }

  clearAll(): void {
    this.store.reset()
  }
}
