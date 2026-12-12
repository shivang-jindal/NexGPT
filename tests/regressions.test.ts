/** Regression tests for the audit findings fixed in v0.2.0. */

import { describe, expect, it } from 'vitest'

import { ApprovalRequiredError, PermissionError, ValidationError } from '../src/core/errors'
import type { MessagingAdapter, SendResult } from '../src/core/messaging'
import { MemoryPersistence, type PersistenceAdapter } from '../src/core/persistence'
import { OperationsService } from '../src/core/service'
import { OperationsStore } from '../src/core/store'
import type { AppData } from '../src/core/types'

function makeService(options: Partial<{ messaging: MessagingAdapter[]; clock: () => number }> = {}) {
  let time = 1_000
  const clock = options.clock ?? (() => time)
  const store = new OperationsStore({ persistence: new MemoryPersistence(), clock })
  const service = new OperationsService({ store, clock, messaging: options.messaging })
  return { service, store, advance: (ms = 1) => (time += ms) }
}

function coOwners(service: OperationsService) {
  return service.store.getState().actors.filter((actor) => actor.role === 'co-owner')
}

class CountingAdapter implements MessagingAdapter {
  readonly name = 'demo-local'
  readonly network = false
  calls = 0
  failFirst = false

  async send(): Promise<SendResult> {
    this.calls += 1
    if (this.failFirst && this.calls === 1) {
      return { status: 'failed', provider: this.name, demo: true, detail: 'Transient failure' }
    }
    return { status: 'sent', provider: this.name, demo: true, detail: 'Delivered in test' }
  }
}

describe('evidence integrity', () => {
  it('preserves the audit trail across a validated restore', () => {
    const { service } = makeService()
    const setup = service.seedDemo()
    const before = service.timeline().length
    const json = service.exportBackup(setup.ownerId)
    service.store.addCustomer(setup.workspaceId, 'Temporary', 'x', 'y', setup.ownerId)
    const plan = service.restoreFromJson(json, setup.ownerId, true)
    expect(plan.ok).toBe(true)
    expect(service.timeline().length).toBeGreaterThan(before)
    expect(service.timeline().some((entry) => entry.action === 'data.restored')).toBe(true)
    expect(service.timeline()[0].seq).toBe(1)
  })

  it('rejects a backup with an unsupported top-level schema version', () => {
    const { service } = makeService()
    const setup = service.seedDemo()
    const document = JSON.parse(service.exportBackup(setup.ownerId))
    document.schemaVersion = 99
    expect(service.restoreFromJson(JSON.stringify(document), setup.ownerId, false).ok).toBe(false)
  })

  it('includes before/after snapshots when a record is deleted', async () => {
    const { service } = makeService()
    const setup = service.seedDemo()
    const customer = service.store.getState().customers[0]
    const { request } = service.requestApproval('delete-record', customer.id, setup.ownerId, setup.ownerId, {
      collection: 'customers',
    })
    const approvers = coOwners(service)
    service.approve(request!.id, approvers[0].id, approvers[0].id)
    service.approve(request!.id, approvers[1].id, approvers[1].id)
    await service.executeApproval(request!.id, approvers[1].id)
    const entry = service.timeline().find((item) => item.action === 'record.deleted')
    expect(entry?.targetType).toBe('customer')
    expect(entry?.before).toBeDefined()
  })
})

describe('approval integrity', () => {
  it('resolves requests and refuses re-approval or re-execution', async () => {
    const { service } = makeService()
    const setup = service.seedDemo()
    const { draft } = await service.createDraftFromSuggestion({ captureText: 'Hello' }, setup.salespersonId)
    const { request } = service.requestApproval('send-message', draft.id, setup.salespersonId, setup.salespersonId)
    const approval = service.approve(request!.id, setup.coOwnerId, setup.coOwnerId)
    expect(approval.request.status).toBe('approved')
    expect(approval.request.resolvedAt).toBeDefined()
    await service.executeApproval(request!.id, setup.coOwnerId)
    expect(service.store.getState().approvals.find((item) => item.id === request!.id)?.status).toBe('executed')
    expect(service.pendingApprovals()).toHaveLength(0)
    expect(() => service.approve(request!.id, setup.coOwnerId, setup.coOwnerId)).toThrow(ValidationError)
    await expect(service.executeApproval(request!.id, setup.coOwnerId)).rejects.toThrow(ValidationError)
  })

  it('does not let a policy downgrade bypass a request captured under review', async () => {
    const { service } = makeService()
    const setup = service.seedDemo()
    const { draft } = await service.createDraftFromSuggestion({ captureText: 'Hello' }, setup.salespersonId)
    service.requestApproval('send-message', draft.id, setup.salespersonId, setup.salespersonId)

    const change = service.requestPolicyChange('send-message', 'auto', setup.ownerId)
    expect(change.request).not.toBeNull()
    const approvers = coOwners(service)
    service.approve(change.request!.id, approvers[0].id, approvers[0].id)
    service.approve(change.request!.id, approvers[1].id, approvers[1].id)
    await service.executeApproval(change.request!.id, approvers[1].id)
    expect(service.store.getState().settings.policy.tiers['send-message']).toBe('auto')

    // The earlier send request still carries its request-time review tier.
    await expect(service.sendDraft(draft.id, setup.salespersonId)).rejects.toBeInstanceOf(ApprovalRequiredError)
  })

  it('denies settings changes to non-owners', () => {
    const { service } = makeService()
    const setup = service.seedDemo()
    expect(() => service.setNetworkMode('opt-in', setup.salespersonId)).toThrow(PermissionError)
    expect(() => service.requestPolicyChange('send-message', 'auto', setup.stockOperatorId)).toThrow(PermissionError)
  })

  it('refuses to execute an approval with an unknown actor', async () => {
    const { service } = makeService()
    const setup = service.seedDemo()
    const customer = service.store.getState().customers[0]
    const { request } = service.requestApproval('delete-record', customer.id, setup.ownerId, setup.ownerId, {
      collection: 'customers',
    })
    const approvers = coOwners(service)
    service.approve(request!.id, approvers[0].id, approvers[0].id)
    service.approve(request!.id, approvers[1].id, approvers[1].id)
    await expect(service.executeApproval(request!.id, 'actor_unknown')).rejects.toThrow('Actor actor_unknown not found')
  })

  it('uses the captured payload even if the caller mutates it later', async () => {
    const { service } = makeService()
    const setup = service.seedDemo()
    const customer = service.store.getState().customers[0]
    const stockBefore = service.store.getState().stock.length
    const payload = { collection: 'customers' }
    const { request } = service.requestApproval('delete-record', customer.id, setup.ownerId, setup.ownerId, payload)
    payload.collection = 'stock'
    const approvers = coOwners(service)
    service.approve(request!.id, approvers[0].id, approvers[0].id)
    service.approve(request!.id, approvers[1].id, approvers[1].id)
    const result = await service.executeApproval(request!.id, approvers[1].id)
    expect(result.ok).toBe(true)
    expect(service.store.getState().customers.some((item) => item.id === customer.id)).toBe(false)
    expect(service.store.getState().stock).toHaveLength(stockBefore)
  })
})

describe('delivery discipline', () => {
  it('allows only one provider call for concurrent sends', async () => {
    const adapter = new CountingAdapter()
    const { service } = makeService({ messaging: [adapter] })
    const setup = service.seedDemo()
    const { draft } = await service.createDraftFromSuggestion({ captureText: 'Hello' }, setup.salespersonId)
    const { request } = service.requestApproval('send-message', draft.id, setup.salespersonId, setup.salespersonId)
    service.approve(request!.id, setup.coOwnerId, setup.coOwnerId)

    const results = await Promise.allSettled([
      service.sendDraft(draft.id, setup.coOwnerId),
      service.sendDraft(draft.id, setup.coOwnerId),
    ])
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1)
    expect(results.filter((result) => result.status === 'rejected')).toHaveLength(1)
    expect(adapter.calls).toBe(1)
    expect(service.store.getState().deliveries).toHaveLength(1)
  })

  it('does not burn the idempotency key after a transient failure', async () => {
    const adapter = new CountingAdapter()
    adapter.failFirst = true
    const { service } = makeService({ messaging: [adapter] })
    const setup = service.seedDemo()
    const { draft } = await service.createDraftFromSuggestion({ captureText: 'Hello' }, setup.salespersonId)
    const { request } = service.requestApproval('send-message', draft.id, setup.salespersonId, setup.salespersonId)
    service.approve(request!.id, setup.coOwnerId, setup.coOwnerId)

    const first = await service.sendDraft(draft.id, setup.coOwnerId)
    expect(first.status).toBe('failed')
    const second = await service.sendDraft(draft.id, setup.coOwnerId)
    expect(second.status).toBe('sent')
    expect(second.duplicate).toBe(false)
    expect(adapter.calls).toBe(2)
    expect(service.store.getState().deliveries).toHaveLength(1)
  })
})

describe('data integrity', () => {
  it('never reuses a record id after deletion', () => {
    const { service, store } = makeService()
    const setup = service.seedDemo()
    const first = store.addCustomer(setup.workspaceId, 'First', 'a', 'b', setup.ownerId)
    store.deleteRecord(setup.workspaceId, 'customers', first.id, setup.ownerId)
    const second = store.addCustomer(setup.workspaceId, 'Second', 'c', 'd', setup.ownerId)
    expect(second.id).not.toBe(first.id)
  })

  it('lets a stock operator record a low-stock capture', () => {
    const { service } = makeService()
    const setup = service.seedDemo()
    const capture = service.recordCapture('low-stock', 'sensor', 'low stock', setup.stockOperatorId)
    expect(capture.kind).toBe('low-stock')
  })

  it('reopens an exception after the condition clears and returns', () => {
    const { service, store } = makeService()
    const setup = service.seedDemo()
    const item = store.getState().stock.find((candidate) => candidate.sku === 'FAB-1002')!
    expect(service.detectExceptions(setup.ownerId)).toHaveLength(1)
    store.adjustStock(setup.workspaceId, item.id, 20, setup.ownerId)
    expect(service.detectExceptions(setup.ownerId)).toHaveLength(0)
    store.adjustStock(setup.workspaceId, item.id, -20, setup.ownerId)
    expect(service.detectExceptions(setup.ownerId)).toHaveLength(1)
  })

  it('does not commit in-memory state when persistence fails', () => {
    const failing: PersistenceAdapter = {
      load: () => null,
      save: () => {
        throw new Error('disk full')
      },
      clear: () => undefined,
    }
    const store = new OperationsStore({ persistence: failing, clock: () => 1 })
    let notifications = 0
    store.subscribe(() => (notifications += 1))
    expect(() => store.createWorkspace('Should not appear')).toThrow('disk full')
    expect(store.getState().workspaces).toHaveLength(0)
    expect(notifications).toBe(0)
  })

  it('refuses to hydrate invalid data', () => {
    const { store } = makeService()
    expect(() => store.hydrate({ schemaVersion: 99 } as AppData)).toThrow(ValidationError)
  })

  it('rejects negative stock adjustments instead of silently clamping', () => {
    const { service, store } = makeService()
    const setup = service.seedDemo()
    const item = store.getState().stock[0]
    expect(() => store.adjustStock(setup.workspaceId, item.id, -item.quantity - 1, setup.ownerId)).toThrow(
      ValidationError,
    )
  })
})
