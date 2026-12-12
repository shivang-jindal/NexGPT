/**
 * Synthetic cross-domain acceptance harness (`npm run test:pilot`).
 *
 * Exercises capture -> task -> approval -> delivery -> evidence ->
 * backup/restore across the real stores. Passing proves only the local
 * workflow boundary; see NEXGPT_PILOT_ACCEPTANCE.md for the human gates.
 */

import { describe, expect, it } from 'vitest'

import { ApprovalRequiredError } from '../src/core/errors'
import { MemoryPersistence } from '../src/core/persistence'
import { OperationsService } from '../src/core/service'
import { OperationsStore } from '../src/core/store'

describe('NexGPT synthetic pilot acceptance (14 checks)', () => {
  it('completes the local workflow across all data domains', async () => {
    const time = 10_000
    const store = new OperationsStore({ persistence: new MemoryPersistence(), clock: () => time })
    const service = new OperationsService({ store, clock: () => time })

    const setup = service.seedDemo()
    let state = service.store.getState()

    // 1. workspace bootstrapped
    expect(state.workspaces).toHaveLength(1)
    // 2. least-privilege roles present
    expect(state.actors.map((actor) => actor.role).sort()).toEqual(
      ['co-owner', 'co-owner', 'owner', 'salesperson', 'stock-operator'].sort(),
    )
    // 3. customer domain
    expect(state.customers[0].name).toBe('Shree Fabrics')
    // 4. inventory domain
    expect(state.stock.some((item) => item.sku === 'FAB-1002')).toBe(true)

    const before = service.detectExceptions(setup.ownerId)
    // 5. low-stock exception generated once, de-duplicated on re-run
    expect(before).toHaveLength(1)
    expect(service.detectExceptions(setup.ownerId)).toHaveLength(0)

    const capture = service.recordCapture(
      'message',
      'Synthetic WhatsApp',
      'Please confirm FAB-1001 availability',
      setup.salespersonId,
    )
    // 6. capture domain
    expect(service.store.getState().captures.some((item) => item.id === capture.id)).toBe(true)

    const task = service.createTaskFromCapture(capture.id, setup.salespersonId, setup.ownerId)
    // 7. task has an accountable owner and source evidence
    expect(task.ownerId).toBe(setup.salespersonId)
    expect(task.sourceCaptureId).toBe(capture.id)

    const { draft, suggestion } = await service.createDraftFromSuggestion(
      { captureText: capture.content, customerName: 'Shree Fabrics' },
      setup.salespersonId,
      { channel: 'internal', customerId: state.customers[0].id, taskId: task.id },
    )
    // 8. AI draft carries provenance and stays offline
    expect(suggestion.inputs).toContain('captureText')
    expect(suggestion.networkUsed).toBe(false)
    expect(suggestion.confidence).toBeLessThan(1)

    await expect(service.sendDraft(draft.id, setup.salespersonId)).rejects.toBeInstanceOf(ApprovalRequiredError)
    // 9. consequential send is blocked before approval
    expect(service.store.getState().deliveries).toHaveLength(0)

    const { request } = service.requestApproval('send-message', draft.id, setup.salespersonId, setup.salespersonId)
    const approval = service.approve(request!.id, setup.coOwnerId, setup.coOwnerId)
    // 10. approval satisfies the review tier
    expect(approval.satisfied).toBe(true)

    const sent = await service.executeApproval(request!.id, setup.coOwnerId)
    // 11. delivery is recorded with an honest demo status
    expect(sent.demo).toBe(true)
    expect(sent.status).toBe('sent')
    expect(service.store.getState().deliveries).toHaveLength(1)

    await expect(service.sendDraft(draft.id, setup.coOwnerId)).rejects.toThrow('already been executed')
    // 12. an executed approval cannot produce a second external side effect
    expect(service.store.getState().deliveries).toHaveLength(1)

    const timeline = service.timeline()
    const seqs = timeline.map((entry) => entry.seq)
    // 13. evidence timeline is append-only and covers the workflow
    expect(seqs).toEqual(seqs.slice().sort((a, b) => a - b))
    expect(timeline.some((entry) => entry.action === 'delivery.recorded')).toBe(true)

    const originalName = service.store.getState().customers[0].name
    const json = service.exportBackup(setup.ownerId)
    service.store.addCustomer(setup.workspaceId, 'Mutated by pilot', 'x', 'y', setup.ownerId)
    const plan = service.restoreFromJson(json, setup.ownerId, true)
    state = service.store.getState()
    // 14. restore is validated and returns the original data
    expect(plan.ok).toBe(true)
    expect(state.customers[0].name).toBe(originalName)
    expect(state.customers.some((customer) => customer.name === 'Mutated by pilot')).toBe(false)
    expect(state.audit.length).toBeGreaterThanOrEqual(timeline.length)
    expect(state.audit.some((entry) => entry.action === 'data.restored')).toBe(true)
  })
})
