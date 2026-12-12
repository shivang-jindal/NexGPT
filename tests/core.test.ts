import { describe, expect, it } from 'vitest'

import { RemoteProviderStub } from '../src/core/ai'
import { ApprovalRequiredError, NetworkDisabledError, PermissionError } from '../src/core/errors'
import { checksum, idempotencyKey } from '../src/core/ids'
import { MemoryPersistence } from '../src/core/persistence'
import { OperationsService } from '../src/core/service'
import { OperationsStore } from '../src/core/store'
import type { Role } from '../src/core/types'
import { validateAppData } from '../src/core/validation'

function makeService(start = 1_000) {
  let time = start
  const store = new OperationsStore({ persistence: new MemoryPersistence(), clock: () => time })
  const service = new OperationsService({ store, clock: () => time })
  return { service, store, advance: (ms = 1) => (time += ms) }
}

function actorsByRole(service: OperationsService, wanted: Role) {
  return service.store.getState().actors.filter((actor) => actor.role === wanted)
}

describe('workspace setup and permissions', () => {
  it('creates a workspace with least-privilege roles', () => {
    const { service } = makeService()
    const setup = service.seedDemo()
    const state = service.store.getState()
    expect(state.workspaces).toHaveLength(1)
    expect(state.actors.filter((a) => a.workspaceId === setup.workspaceId)).toHaveLength(5)
    expect(actorsByRole(service, 'owner')).toHaveLength(1)
    expect(actorsByRole(service, 'co-owner')).toHaveLength(2)
  })

  it('refuses a send request from a stock operator', () => {
    const { service } = makeService()
    const setup = service.seedDemo()
    expect(() => service.requestApproval('send-message', 'draft_x', setup.stockOperatorId, setup.stockOperatorId)).toThrow(
      PermissionError,
    )
  })
})

describe('capture, exceptions and evidence', () => {
  it('turns a capture into an owned task with a recorded source', () => {
    const { service } = makeService()
    const setup = service.seedDemo()
    const capture = service.recordCapture('message', 'WhatsApp', 'Please quote 20 units', setup.salespersonId)
    const task = service.createTaskFromCapture(capture.id, setup.salespersonId, setup.ownerId)
    expect(task.ownerId).toBe(setup.salespersonId)
    expect(task.sourceCaptureId).toBe(capture.id)
    expect(service.timeline(task.id).some((entry) => entry.action === 'task.created')).toBe(true)
  })

  it('creates each low-stock exception task only once', async () => {
    const { service } = makeService()
    const setup = service.seedDemo()
    const first = service.detectExceptions(setup.ownerId)
    const second = service.detectExceptions(setup.ownerId)
    expect(first).toHaveLength(1)
    expect(second).toHaveLength(0)
    expect(service.lowStockItems()).toHaveLength(1)
  })

  it('keeps an append-only audit timeline with monotonic sequence numbers', () => {
    const { service } = makeService()
    service.seedDemo()
    const seqs = service.timeline().map((entry) => entry.seq)
    expect(seqs).toEqual(seqs.slice().sort((a, b) => a - b))
    expect(new Set(seqs).size).toBe(seqs.length)
    expect(service.timeline()[0].seq).toBe(1)
  })
})

describe('approval gates and delivery', () => {
  it('blocks a send until approval is granted', async () => {
    const { service } = makeService()
    const setup = service.seedDemo()
    const { draft } = await service.createDraftFromSuggestion(
      { captureText: 'Need stock confirmation' },
      setup.salespersonId,
      { channel: 'internal' },
    )
    await expect(service.sendDraft(draft.id, setup.salespersonId)).rejects.toBeInstanceOf(ApprovalRequiredError)
  })

  it('refuses self-approval', async () => {
    const { service } = makeService()
    const setup = service.seedDemo()
    const { draft } = await service.createDraftFromSuggestion({ captureText: 'Quote' }, setup.salespersonId)
    const { request } = service.requestApproval('send-message', draft.id, setup.salespersonId, setup.salespersonId)
    expect(request).not.toBeNull()
    expect(() => service.approve(request!.id, setup.salespersonId, setup.salespersonId)).toThrow(PermissionError)
  })

  it('sends only after approval and never twice for one idempotency key', async () => {
    const { service } = makeService()
    const setup = service.seedDemo()
    const { draft } = await service.createDraftFromSuggestion({ captureText: 'Confirm stock' }, setup.salespersonId, {
      channel: 'internal',
    })
    const { request } = service.requestApproval('send-message', draft.id, setup.salespersonId, setup.salespersonId)
    const approval = service.approve(request!.id, setup.coOwnerId, setup.coOwnerId)
    expect(approval.satisfied).toBe(true)
    const result = await service.executeApproval(request!.id, setup.coOwnerId)
    expect(result.ok).toBe(true)
    expect(result.demo).toBe(true)
    expect(service.store.getState().deliveries).toHaveLength(1)
    await expect(service.sendDraft(draft.id, setup.coOwnerId)).rejects.toThrow('already been executed')
    expect(service.store.getState().deliveries).toHaveLength(1)
    expect(service.store.getState().approvals.find((item) => item.id === request!.id)?.status).toBe('executed')
  })

  it('requires two distinct approvers for dual-control deletion', async () => {
    const { service } = makeService()
    const setup = service.seedDemo()
    const customer = service.store.getState().customers[0]
    const { request } = service.requestApproval('delete-record', customer.id, setup.ownerId, setup.ownerId, {
      collection: 'customers',
    })
    const approvers = actorsByRole(service, 'co-owner')
    const first = service.approve(request!.id, approvers[0].id, approvers[0].id)
    expect(first.satisfied).toBe(false)
    const second = service.approve(request!.id, approvers[1].id, approvers[1].id)
    expect(second.satisfied).toBe(true)
    const result = await service.executeApproval(request!.id, approvers[1].id)
    expect(result.ok).toBe(true)
    expect(service.store.getState().customers.some((item) => item.id === customer.id)).toBe(false)
  })

  it('blocks a network adapter in local-only mode and records the attempt', async () => {
    const { service } = makeService()
    const setup = service.seedDemo()
    const { draft } = await service.createDraftFromSuggestion({ captureText: 'Send via official' }, setup.salespersonId, {
      channel: 'whatsapp',
    })
    const { request } = service.requestApproval('send-message', draft.id, setup.salespersonId, setup.salespersonId)
    service.approve(request!.id, setup.coOwnerId, setup.coOwnerId)
    await expect(service.sendDraft(draft.id, setup.coOwnerId)).rejects.toBeInstanceOf(NetworkDisabledError)
    expect(service.store.getState().session.outboundBlockedCount).toBe(1)
    expect(service.store.getState().drafts.find((item) => item.id === draft.id)?.status).toBe('blocked')
  })
})

describe('AI provenance and network discipline', () => {
  it('produces a deterministic offline suggestion with visible provenance', async () => {
    const { service } = makeService()
    const setup = service.seedDemo()
    const first = await service.suggestReply({ captureText: 'Stock check' }, setup.salespersonId)
    const second = await service.suggestReply({ captureText: 'Stock check' }, setup.salespersonId)
    expect(first.text).toBe(second.text)
    expect(first.networkUsed).toBe(false)
    expect(first.confidence).toBeLessThan(1)
    expect(first.inputs).toContain('captureText')
    expect(first.provider).toBe('deterministic-demo')
  })

  it('refuses a remote AI provider in local-only mode', async () => {
    let time = 1_000
    const store = new OperationsStore({ persistence: new MemoryPersistence(), clock: () => time })
    const service = new OperationsService({
      store,
      clock: () => time,
      ai: new RemoteProviderStub(),
    })
    service.seedDemo()
    await expect(service.suggestReply({ captureText: 'secret' }, service.store.getState().actors[0].id)).rejects.toBeInstanceOf(
      NetworkDisabledError,
    )
    expect(service.store.getState().session.outboundBlockedCount).toBe(1)
  })
})

describe('backup and restore', () => {
  it('round-trips a backup and restores the original customer data', async () => {
    const { service } = makeService()
    const setup = service.seedDemo()
    const originalName = service.store.getState().customers[0].name
    const json = service.exportBackup(setup.ownerId)
    service.store.addCustomer(setup.workspaceId, 'Changed name', 'x', 'y', setup.ownerId)
    const plan = service.restoreFromJson(json, setup.ownerId, false)
    expect(plan.ok).toBe(true)
    expect(plan.summary.find((row) => row.domain === 'customers')?.after).toBe(2)
    expect(service.store.getState().customers.some((customer) => customer.name === 'Changed name')).toBe(true)
    service.restoreFromJson(json, setup.ownerId, true)
    expect(service.store.getState().customers[0].name).toBe(originalName)
    expect(service.store.getState().customers.some((customer) => customer.name === 'Changed name')).toBe(false)
  })

  it('rejects a checksum-mismatched document without replacing data', () => {
    const { service } = makeService()
    const setup = service.seedDemo()
    const document = JSON.parse(service.exportBackup(setup.ownerId))
    document.checksum = '00000000'
    const before = service.store.getState().customers.length
    const plan = service.restoreFromJson(JSON.stringify(document), setup.ownerId, true)
    expect(plan.ok).toBe(false)
    expect(plan.errors.join(' ')).toContain('checksum')
    expect(service.store.getState().customers).toHaveLength(before)
  })

  it('rejects malformed data at the storage boundary', () => {
    expect(validateAppData({ schemaVersion: 1 }).ok).toBe(false)
    expect(validateAppData(null).ok).toBe(false)
  })

  it('uses stable idempotency keys and checksums', () => {
    expect(idempotencyKey('send', 'a', 'b')).toBe(idempotencyKey('send', 'a', 'b'))
    expect(checksum({ a: 1 })).toBe(checksum({ a: 1 }))
    expect(checksum({ a: 1 })).not.toBe(checksum({ a: 2 }))
  })
})
