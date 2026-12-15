import { useState, type ChangeEvent, type ReactNode } from 'react'

import { approvalsNeeded, isSatisfied, tierForRequest } from '../core/approval'
import type { RestorePlan } from '../core/backup'
import { service } from '../state/useOperations'
import { useOperations } from '../state/useOperations'
import type {
  ApprovalAction,
  ApprovalTier,
  CaptureKind,
  Draft,
  NetworkMode,
  Role,
  TaskStatus,
} from '../core/types'

type Tab = 'overview' | 'capture' | 'tasks' | 'approvals' | 'drafts' | 'evidence' | 'backup' | 'settings'
type Notice = { kind: 'info' | 'error'; text: string }
type Run = (successText: string, fn: () => unknown) => void

const TABS: Array<{ id: Tab; label: string }> = [
  { id: 'overview', label: 'Overview' },
  { id: 'capture', label: 'Inbox' },
  { id: 'tasks', label: 'Tasks' },
  { id: 'approvals', label: 'Approvals' },
  { id: 'drafts', label: 'Drafts & send' },
  { id: 'evidence', label: 'Evidence' },
  { id: 'backup', label: 'Backup' },
  { id: 'settings', label: 'Settings' },
]

const ACTIONS: ApprovalAction[] = ['send-message', 'adjust-stock', 'delete-record', 'export-data', 'change-policy']
const TIERS: ApprovalTier[] = ['auto', 'review', 'dual']

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function Card({ title, subtitle, children }: { title: string; subtitle?: string; children: ReactNode }) {
  return (
    <section className="card">
      <header className="card-head">
        <h2>{title}</h2>
        {subtitle && <p className="muted">{subtitle}</p>}
      </header>
      <div className="card-body">{children}</div>
    </section>
  )
}

function Badge({ children, tone = 'neutral' }: { children: ReactNode; tone?: 'neutral' | 'good' | 'warn' | 'bad' }) {
  return <span className={`badge badge-${tone}`}>{children}</span>
}

export function App() {
  // Subscribing re-renders the tree on every audited store transaction.
  useOperations((slice) => slice.version)
  const state = service.store.getState()
  const [tab, setTab] = useState<Tab>('overview')
  const [selectedActorId, setSelectedActorId] = useState('')
  const [notice, setNotice] = useState<Notice | null>(null)

  // Derive a valid actor each render: after Clear all + re-bootstrap the old
  // id no longer exists, so fall back to the first current actor.
  const actorId = state.actors.some((actor) => actor.id === selectedActorId)
    ? selectedActorId
    : (state.actors[0]?.id ?? '')

  const notify = (kind: Notice['kind'], text: string) => setNotice({ kind, text })

  const run: Run = (successText, fn) => {
    try {
      const result = fn()
      if (result && typeof (result as Promise<unknown>).then === 'function') {
        Promise.resolve(result)
          .then(() => notify('info', successText))
          .catch((error) => notify('error', message(error)))
      } else {
        notify('info', successText)
      }
    } catch (error) {
      notify('error', message(error))
    }
  }

  const actorName = state.actors.find((actor) => actor.id === actorId)?.name ?? 'Select an actor'

  if (state.workspaces.length === 0) {
    return (
      <div className="app-shell">
        <Onboarding onDone={(text) => notify('info', text)} />
        {notice && (
          <div className={`toast toast-${notice.kind}`} role="status">
            {notice.text}
          </div>
        )}
      </div>
    )
  }

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand">
          <div className="brand-mark">N</div>
          <div>
            <h1>NexGPT Operations</h1>
            <p className="subtitle">Local-first exception handling · {state.workspaces[0].name}</p>
          </div>
        </div>
        <div className="topbar-right">
          <label className="actor-picker">
            <span>Acting as</span>
            <select value={actorId} onChange={(event) => setSelectedActorId(event.target.value)}>
              {state.actors.map((actor) => (
                <option key={actor.id} value={actor.id}>
                  {actor.name} · {actor.role}
                </option>
              ))}
            </select>
          </label>
          <Badge tone={state.settings.networkMode === 'local-only' ? 'good' : 'warn'}>
            {state.settings.networkMode === 'local-only' ? 'Local-only' : 'Opt-in network'}
          </Badge>
        </div>
      </header>

      <nav className="tabs" aria-label="Sections">
        {TABS.map((item) => (
          <button
            key={item.id}
            className={tab === item.id ? 'tab active' : 'tab'}
            onClick={() => setTab(item.id)}
            type="button"
          >
            {item.label}
          </button>
        ))}
      </nav>

      <main className="content">
        {tab === 'overview' && <Overview actorId={actorId} actorName={actorName} run={run} />}
        {tab === 'capture' && <CaptureView actorId={actorId} actors={state.actors} run={run} />}
        {tab === 'tasks' && <TasksView actorId={actorId} actors={state.actors} run={run} />}
        {tab === 'approvals' && <ApprovalsView actorId={actorId} actors={state.actors} notify={notify} />}
        {tab === 'drafts' && <DraftsView actorId={actorId} notify={notify} />}
        {tab === 'evidence' && <EvidenceView />}
        {tab === 'backup' && <BackupView actorId={actorId} run={run} notify={notify} />}
        {tab === 'settings' && <SettingsView actorId={actorId} run={run} notify={notify} />}
      </main>

      {notice && (
        <div className={`toast toast-${notice.kind}`} role="status">
          {notice.text}
          <button className="toast-close" onClick={() => setNotice(null)} type="button" aria-label="Dismiss">
            ×
          </button>
        </div>
      )}
    </div>
  )
}

function Onboarding({ onDone }: { onDone: (text: string) => void }) {
  const [workspace, setWorkspace] = useState('My Wholesale')
  const [owner, setOwner] = useState('Owner')
  const [coOwner, setCoOwner] = useState('Co-owner')
  const [sales, setSales] = useState('Salesperson')
  const [stock, setStock] = useState('Stock operator')

  return (
    <div className="onboarding">
      <div className="onboarding-head">
        <div className="brand-mark large">N</div>
        <h1>NexGPT Operations</h1>
        <p className="muted">A local-first workspace for wholesale exceptions, approvals and evidence.</p>
      </div>
      <Card title="Set up a workspace" subtitle="Roles follow least privilege. Nothing leaves this device unless you opt in.">
        <div className="form-grid">
          <label>Workspace name<input value={workspace} onChange={(e) => setWorkspace(e.target.value)} /></label>
          <label>Owner (approver)<input value={owner} onChange={(e) => setOwner(e.target.value)} /></label>
          <label>Co-owner (approver)<input value={coOwner} onChange={(e) => setCoOwner(e.target.value)} /></label>
          <label>Salesperson (can draft &amp; request sends)<input value={sales} onChange={(e) => setSales(e.target.value)} /></label>
          <label>Stock operator (can request stock changes)<input value={stock} onChange={(e) => setStock(e.target.value)} /></label>
        </div>
        <div className="row gap">
          <button
            className="primary"
            type="button"
            onClick={() => {
              service.bootstrap({ workspace, owner, coOwner, salesperson: sales, stockOperator: stock })
              onDone('Workspace created. Add records and capture your first exception.')
            }}
          >
            Create workspace
          </button>
          <button
            type="button"
            onClick={() => {
              service.seedDemo()
              onDone('Demo data loaded. Try Inbox → Tasks → Drafts → Approvals.')
            }}
          >
            Load demo data
          </button>
        </div>
      </Card>
      <p className="fineprint">
        This is a reference build: local-first persistence, no credentials, deterministic offline AI. It is not
        accounting software, an ERP, an official WhatsApp product, or a guarantee of any AI result. See the documentation
        and pilot checklist before real customer data.
      </p>
    </div>
  )
}

function Overview({ actorId, actorName, run }: { actorId: string; actorName: string; run: Run }) {
  const state = service.store.getState()
  const low = service.lowStockItems()
  const openTasks = state.tasks.filter((task) => task.status === 'open' || task.status === 'in-review')
  const pending = service.pendingApprovals()

  return (
    <div className="stack">
      <div className="stat-grid">
        <div className="stat"><span>Customers</span><strong>{state.customers.length}</strong></div>
        <div className="stat"><span>Stock items</span><strong>{state.stock.length}</strong></div>
        <div className="stat"><span>Open tasks</span><strong>{openTasks.length}</strong></div>
        <div className="stat"><span>Pending approvals</span><strong>{pending.length}</strong></div>
      </div>

      <Card title="Primary workflow" subtitle={`Acting as ${actorName}`}>
        <ol className="steps">
          <li>Capture a message, screenshot note or low-stock event in <strong>Inbox</strong>.</li>
          <li>Convert it into an owned task; exceptions can be detected automatically.</li>
          <li>Prepare a reply with the offline AI draft — its inputs and confidence are shown.</li>
          <li>Request approval. Nothing is sent until an approver acts in <strong>Approvals</strong>.</li>
          <li>Review the append-only <strong>Evidence</strong> timeline and export a validated backup.</li>
        </ol>
        <div className="row gap wrap">
          <button
            className="primary"
            type="button"
            onClick={() => run('Stock exceptions checked (duplicates skipped)', () => service.detectExceptions(actorId))}
          >
            Detect stock exceptions
          </button>
          <Badge tone={low.length > 0 ? 'warn' : 'good'}>
            {low.length === 0 ? 'No exceptions right now' : `${low.length} item(s) at or below reorder level`}
          </Badge>
        </div>
      </Card>

      <Card title="Stock exceptions" subtitle="A task is created once per item until the condition clears.">
        {low.length === 0 ? (
          <p className="muted">All monitored items are above their reorder level.</p>
        ) : (
          <table className="table">
            <thead><tr><th>SKU</th><th>Item</th><th>Qty</th><th>Reorder at</th></tr></thead>
            <tbody>
              {low.map((item) => (
                <tr key={item.id}>
                  <td><code>{item.sku}</code></td>
                  <td>{item.name}</td>
                  <td className="num">{item.quantity}</td>
                  <td className="num">{item.reorderLevel}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </div>
  )
}

interface ActorLike { id: string; name: string; role: Role }

function CaptureView({ actorId, actors, run }: { actorId: string; actors: ActorLike[]; run: Run }) {
  const state = service.store.getState()
  const [kind, setKind] = useState<CaptureKind>('message')
  const [source, setSource] = useState('WhatsApp (synthetic)')
  const [content, setContent] = useState('')
  const [attachment, setAttachment] = useState('')
  const [selectedOwnerId, setSelectedOwnerId] = useState(actorId)
  const ownerId = actors.some((actor) => actor.id === selectedOwnerId) ? selectedOwnerId : actorId

  return (
    <div className="stack">
      <Card title="Record an incoming event" subtitle="Screenshots are stored as metadata only in this build.">
        <div className="form-grid">
          <label>Type
            <select value={kind} onChange={(e) => setKind(e.target.value as CaptureKind)}>
              <option value="message">Message</option>
              <option value="screenshot">Screenshot note</option>
              <option value="low-stock">Low-stock event</option>
            </select>
          </label>
          <label>Source<input value={source} onChange={(e) => setSource(e.target.value)} /></label>
          <label className="wide">Content<textarea value={content} rows={3} onChange={(e) => setContent(e.target.value)} placeholder="Past message or observed event" /></label>
          <label>Screenshot filename (optional)<input value={attachment} onChange={(e) => setAttachment(e.target.value)} /></label>
          <label>Task owner
            <select value={ownerId} onChange={(e) => setSelectedOwnerId(e.target.value)}>
              {actors.map((actor) => <option key={actor.id} value={actor.id}>{actor.name}</option>)}
            </select>
          </label>
        </div>
        <div className="row gap">
          <button
            className="primary"
            type="button"
            disabled={content.trim().length === 0}
            onClick={() => {
              const capture = service.recordCapture(
                kind,
                source,
                content,
                actorId,
                attachment ? { name: attachment, mimeType: 'application/octet-stream', size: 0 } : undefined,
              )
              setContent('')
              setAttachment('')
              run('Capture recorded', () => service.createTaskFromCapture(capture.id, ownerId, actorId))
            }}
          >
            Record capture &amp; create task
          </button>
        </div>
      </Card>

      <Card title="Recent captures" subtitle="Every capture and task creation is written to the evidence timeline.">
        <table className="table">
          <thead><tr><th>When</th><th>Type</th><th>Source</th><th>Content</th></tr></thead>
          <tbody>
            {state.captures.slice().reverse().slice(0, 20).map((capture) => (
              <tr key={capture.id}>
                <td className="nowrap">{new Date(capture.capturedAt).toLocaleString()}</td>
                <td><Badge>{capture.kind}</Badge></td>
                <td>{capture.source}</td>
                <td>{capture.content}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </div>
  )
}

function TasksView({ actorId, actors, run }: { actorId: string; actors: ActorLike[]; run: Run }) {
  const state = service.store.getState()
  const [ownerByTask, setOwnerByTask] = useState<Record<string, string>>({})

  return (
    <Card title="Tasks" subtitle="Assign an owner and update status. Changes are audited with before/after values.">
      {state.tasks.length === 0 ? (
        <p className="muted">No tasks yet. Record a capture or detect stock exceptions first.</p>
      ) : (
        <table className="table">
          <thead><tr><th>Task</th><th>Owner</th><th>Status</th><th>Source</th><th>Action</th></tr></thead>
          <tbody>
            {state.tasks.map((task) => {
              const owner = ownerByTask[task.id] ?? task.ownerId
              return (
                <tr key={task.id}>
                  <td><strong>{task.title}</strong><div className="muted small">{task.detail}</div></td>
                  <td>
                    <select value={owner} onChange={(e) => setOwnerByTask((prev) => ({ ...prev, [task.id]: e.target.value }))}>
                      {actors.map((actor) => <option key={actor.id} value={actor.id}>{actor.name}</option>)}
                    </select>
                  </td>
                  <td>
                    <select
                      value={task.status}
                      onChange={(e) => run('Task status updated', () => service.setTaskStatus(task.id, e.target.value as TaskStatus, actorId))}
                    >
                      {['open', 'in-review', 'approved', 'done', 'blocked'].map((status) => (
                        <option key={status} value={status}>{status}</option>
                      ))}
                    </select>
                  </td>
                  <td>{task.sourceCaptureId ? <Badge>evidence linked</Badge> : 'manual'}</td>
                  <td className="row gap">
                    <button type="button" onClick={() => run('Owner assigned', () => service.assignTask(task.id, owner, actorId))}>Assign</button>
                    {task.status !== 'done' && (
                      <button
                        className="primary"
                        type="button"
                        onClick={() => run('Task marked done', () => service.setTaskStatus(task.id, 'done', actorId))}
                      >
                        Done
                      </button>
                    )}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      )}
    </Card>
  )
}

function ApprovalsView({
  actorId,
  actors,
  notify,
}: {
  actorId: string
  actors: ActorLike[]
  notify: (kind: Notice['kind'], text: string) => void
}) {
  const state = service.store.getState()
  const pending = service.pendingApprovals()
  const [busyRequests, setBusyRequests] = useState<string[]>([])
  const actor = actors.find((candidate) => candidate.id === actorId)
  const canApprove = actor?.role === 'owner' || actor?.role === 'co-owner'
  const tierFor = (action: ApprovalAction) => state.settings.policy.tiers[action]

  return (
    <div className="stack">
      <Card title="Approval inbox" subtitle="You cannot approve your own request. Dual control needs two distinct approvers.">
        {!canApprove && <p className="notice-line">You are acting as {actor?.role}; only owners/co-owners can approve or execute.</p>}
        {pending.length === 0 ? (
          <p className="muted">No pending approvals. Create a draft in “Drafts &amp; send” or request a stock change.</p>
        ) : (
          <table className="table">
            <thead><tr><th>Action</th><th>Target</th><th>Requested by</th><th>Approvals</th><th>Decision</th></tr></thead>
            <tbody>
              {pending.map((request) => {
                const satisfied = isSatisfied(request, state.settings.policy)
                return (
                  <tr key={request.id}>
                    <td><code>{request.action}</code><div className="muted small">{tierFor(request.action)} tier</div></td>
                    <td><code>{request.targetId}</code></td>
                    <td>{actors.find((a) => a.id === request.requestedBy)?.name ?? request.requestedBy}</td>
                    <td>
                      {request.approvals.length}/{approvalsNeeded(tierForRequest(request, state.settings.policy))}
                      {satisfied && <span> <Badge tone="good">ready</Badge></span>}
                      {request.status === 'approved' && <span> <Badge>approved</Badge></span>}
                    </td>
                    <td className="row gap">
                      <button
                        type="button"
                        disabled={!canApprove || request.status !== 'pending'}
                        onClick={() => {
                          try {
                            const result = service.approve(request.id, actorId, actorId)
                            notify('info', result.satisfied ? 'Approval satisfied — execute it now' : 'Approval recorded; more approvals needed')
                          } catch (error) { notify('error', message(error)) }
                        }}
                      >
                        Approve
                      </button>
                      <button
                        type="button"
                        disabled={!canApprove || request.status !== 'pending'}
                        onClick={() => {
                          try { service.reject(request.id, actorId, actorId); notify('info', 'Request rejected') }
                          catch (error) { notify('error', message(error)) }
                        }}
                      >
                        Reject
                      </button>
                      <button
                        className="primary"
                        type="button"
                        disabled={!canApprove || !satisfied || busyRequests.includes(request.id)}
                        onClick={() => {
                          setBusyRequests((current) => [...current, request.id])
                          Promise.resolve(service.executeApproval(request.id, actorId))
                            .then((result) => notify(result.ok ? 'info' : 'error', result.detail))
                            .catch((error) => notify('error', message(error)))
                            .finally(() => setBusyRequests((current) => current.filter((id) => id !== request.id)))
                        }}
                      >
                        Execute
                      </button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        )}
      </Card>
    </div>
  )
}

function DraftsView({
  actorId,
  notify,
}: {
  actorId: string
  notify: (kind: Notice['kind'], text: string) => void
}) {
  const state = service.store.getState()
  const [captureText, setCaptureText] = useState('')
  const [customerId, setCustomerId] = useState('')
  const [channel, setChannel] = useState<Draft['channel']>('internal')
  const [to, setTo] = useState('')
  const [suggestion, setSuggestion] = useState<string>('')
  const [busy, setBusy] = useState(false)

  const generate = async () => {
    setBusy(true)
    try {
      const customer = state.customers.find((item) => item.id === customerId)
      const result = await service.createDraftFromSuggestion(
        { captureText, customerName: customer?.name, tone: 'polite' },
        actorId,
        { channel, customerId: customerId || undefined, to },
      )
      setSuggestion(
        `${result.suggestion.text}\n\nProvider: ${result.suggestion.provider} · model: ${result.suggestion.model} · ` +
          `confidence: ${result.suggestion.confidence} · inputs: ${result.suggestion.inputs.join(', ')}`,
      )
    } catch (error) {
      setSuggestion(`Error: ${message(error)}`)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="stack">
      <Card title="Prepare a reply" subtitle="The offline provider shows its inputs and confidence. Nothing is auto-sent.">
        <div className="form-grid">
          <label className="wide">Capture text<textarea rows={3} value={captureText} onChange={(e) => setCaptureText(e.target.value)} /></label>
          <label>Customer
            <select value={customerId} onChange={(e) => setCustomerId(e.target.value)}>
              <option value="">None</option>
              {state.customers.map((customer) => <option key={customer.id} value={customer.id}>{customer.name}</option>)}
            </select>
          </label>
          <label>Channel
            <select value={channel} onChange={(e) => setChannel(e.target.value as Draft['channel'])}>
              <option value="internal">Internal / demo (no real message)</option>
              <option value="click-to-chat">Click-to-chat hand-off</option>
              <option value="whatsapp">Official boundary (blocked locally)</option>
            </select>
          </label>
          <label>Recipient (for click-to-chat)<input value={to} onChange={(e) => setTo(e.target.value)} placeholder="919999999999" /></label>
        </div>
        <div className="row gap">
          <button className="primary" type="button" disabled={busy || captureText.trim().length === 0} onClick={generate}>
            {busy ? 'Generating…' : 'Generate offline draft'}
          </button>
        </div>
        {suggestion && <pre className="suggestion">{suggestion}</pre>}
      </Card>

      <Card title="Drafts & delivery" subtitle="A send requires a satisfied approval. Repeated sends with the same key are ignored.">
        {state.drafts.length === 0 ? (
          <p className="muted">No drafts yet.</p>
        ) : (
          <table className="table">
            <thead><tr><th>Draft</th><th>Channel</th><th>Status</th><th>Delivery</th><th>Action</th></tr></thead>
            <tbody>
              {state.drafts.slice().reverse().map((draft) => {
                const delivery = state.deliveries.find((item) => item.draftId === draft.id)
                return (
                  <tr key={draft.id}>
                    <td className="draft-body">{draft.body}</td>
                    <td>{draft.channel}</td>
                    <td><Badge tone={draft.status === 'sent' ? 'good' : draft.status === 'blocked' || draft.status === 'failed' ? 'bad' : 'neutral'}>{draft.status}</Badge></td>
                    <td>
                      {delivery ? (
                        <span>
                          <Badge tone={delivery.demo ? 'warn' : 'neutral'}>{delivery.status}{delivery.demo ? ' (demo)' : ''}</Badge>
                          <div className="muted small">{delivery.provider}</div>
                        </span>
                      ) : (
                        <span className="muted small">not sent</span>
                      )}
                    </td>
                    <td>
                      <button
                        type="button"
                        disabled={delivery !== undefined}
                        onClick={() => {
                          try {
                            const result = service.requestApproval('send-message', draft.id, actorId, actorId, {
                              body: draft.body,
                              to: draft.to,
                              channel: draft.channel,
                            })
                            notify('info', result.request ? 'Send approval requested' : 'No approval needed (auto tier)')
                          } catch (error) {
                            notify('error', message(error))
                          }
                        }}
                      >
                        Request send approval
                      </button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        )}
      </Card>
    </div>
  )
}

function EvidenceView() {
  const state = service.store.getState()
  const [target, setTarget] = useState('')
  const entries = service.timeline(target || undefined).slice().reverse()

  return (
    <Card title="Evidence timeline" subtitle="Append-only: each change records actor, time, source and before/after values.">
      <div className="row gap">
        <label>Filter by record
          <select value={target} onChange={(e: ChangeEvent<HTMLSelectElement>) => setTarget(e.target.value)}>
            <option value="">All records</option>
            {[...state.tasks, ...state.drafts, ...state.customers].map((item) => (
              <option key={item.id} value={item.id}>{item.id} — {'title' in item ? item.title : 'body' in item ? item.body.slice(0, 30) : item.name}</option>
            ))}
          </select>
        </label>
        <Badge>{entries.length} entries</Badge>
      </div>
      <table className="table">
        <thead><tr><th>#</th><th>When</th><th>Action</th><th>Actor</th><th>Source</th><th>Detail</th></tr></thead>
        <tbody>
          {entries.map((entry) => (
            <tr key={entry.seq}>
              <td className="num">{entry.seq}</td>
              <td className="nowrap">{new Date(entry.at).toLocaleString()}</td>
              <td><code>{entry.action}</code></td>
              <td>{state.actors.find((actor) => actor.id === entry.actorId)?.name ?? entry.actorId}</td>
              <td><Badge tone={entry.source === 'provider' ? 'warn' : 'neutral'}>{entry.source}</Badge></td>
              <td>{entry.detail}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  )
}

function BackupView({
  actorId,
  run,
  notify,
}: {
  actorId: string
  run: Run
  notify: (kind: Notice['kind'], text: string) => void
}) {
  const [text, setText] = useState('')
  const [plan, setPlan] = useState<RestorePlan | null>(null)

  const loadFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    if (!file) return
    setText(await file.text())
    setPlan(null)
    event.target.value = ''
  }

  const exportNow = () => {
    run('Backup exported', () => {
      const json = service.exportBackup(actorId)
      const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }))
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = `nexgpt-backup-${new Date().toISOString().slice(0, 10)}.json`
      anchor.click()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
    })
  }

  return (
    <div className="stack">
      <Card title="Export" subtitle="A checksummed, versioned document containing all data domains.">
        <button className="primary" type="button" onClick={exportNow}>Download backup JSON</button>
      </Card>

      <Card title="Restore" subtitle="Dry-run first: the plan shows per-domain counts before anything is replaced.">
        <div className="row gap wrap">
          <input type="file" accept="application/json" onChange={loadFile} />
          <button type="button" disabled={!text} onClick={() => setPlan(service.restoreFromJson(text, actorId, false))}>
            Dry-run restore
          </button>
          <button
            className="primary"
            type="button"
            disabled={!text || !plan?.ok}
            onClick={() => {
              const result = service.restoreFromJson(text, actorId, true)
              notify(result.ok ? 'info' : 'error', result.ok ? 'Verified backup restored' : result.errors.join('; '))
            }}
          >
            Apply verified restore
          </button>
        </div>
        <label className="wide">Backup JSON<textarea rows={6} value={text} onChange={(e) => setText(e.target.value)} placeholder="Paste a backup document or choose a file" /></label>
        {plan && (
          <div className={plan.ok ? 'plan plan-ok' : 'plan plan-bad'}>
            <strong>{plan.ok ? 'Validated — safe to apply' : 'Restore blocked'}</strong>
            {plan.errors.length > 0 && <ul>{plan.errors.map((error) => <li key={error}>{error}</li>)}</ul>}
            <table className="table compact">
              <thead><tr><th>Domain</th><th>Current</th><th>From backup</th></tr></thead>
              <tbody>
                {plan.summary.map((row) => (
                  <tr key={row.domain}><td>{row.domain}</td><td className="num">{row.before}</td><td className="num">{row.after}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card title="Danger zone" subtitle="Deleting local data cannot be undone unless you have an exported backup.">
        <button
          type="button"
          onClick={() => {
            if (window.confirm('Delete all local NexGPT data from this browser?')) {
              service.clearAll()
              notify('info', 'Local data cleared')
            }
          }}
        >
          Clear all local data
        </button>
      </Card>
    </div>
  )
}

function SettingsView({
  actorId,
  run,
  notify,
}: {
  actorId: string
  run: Run
  notify: (kind: Notice['kind'], text: string) => void
}) {
  const state = service.store.getState()
  const summary = service.securitySummary()
  const isOwner = state.actors.find((actor) => actor.id === actorId)?.role === 'owner'

  return (
    <div className="stack">
      <Card title="Network posture" subtitle="Network-capable providers are refused in local-only mode and the attempt is recorded.">
        <div className="row gap">
          {(['local-only', 'opt-in'] as NetworkMode[]).map((mode) => (
            <button
              key={mode}
              className={state.settings.networkMode === mode ? 'primary' : ''}
              type="button"
              disabled={!isOwner}
              onClick={() => run(`Network mode set to ${mode}`, () => service.setNetworkMode(mode, actorId))}
            >
              {mode}
            </button>
          ))}
        </div>
        <p className="muted small">Blocked outbound attempts: {summary.blockedAttempts}</p>
      </Card>

      <Card
        title="Approval policy"
        subtitle="Owner-only changes. Every tier change is itself a dual-approved action before it takes effect."
      >
        {!isOwner && <p className="notice-line">Only the workspace owner can request policy changes.</p>}
        <table className="table">
          <thead><tr><th>Action</th><th>Current tier</th><th>Propose change</th></tr></thead>
          <tbody>
            {ACTIONS.map((action) => (
              <tr key={action}>
                <td><code>{action}</code></td>
                <td><Badge tone="good">{state.settings.policy.tiers[action]}</Badge></td>
                <td>
                  <select
                    value={state.settings.policy.tiers[action]}
                    disabled={!isOwner}
                    onChange={(e) => {
                      try {
                        const result = service.requestPolicyChange(action, e.target.value as ApprovalTier, actorId)
                        notify(
                          'info',
                          result.request ? 'Policy change requested — approve it twice in Approvals' : 'No change needed',
                        )
                      } catch (error) {
                        notify('error', message(error))
                      }
                    }}
                  >
                    {TIERS.map((tier) => <option key={tier} value={tier}>{tier}</option>)}
                  </select>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>

      <Card title="Security & limits" subtitle="What this build does and does not claim.">
        <ul className="limits">
          <li>Adapters: {summary.adapters.join(', ')}. No provider credentials are configured.</li>
          <li>AI: {summary.aiProvider} — deterministic, offline, confidence below certainty.</li>
          <li>Not accounting software, not ERP, no autonomous sending, no guaranteed AI verdict.</li>
          <li>Local persistence is a reference store; a real pilot needs the sidecar store and a customer restore drill.</li>
          <li>Official WhatsApp adapter, Firebase rules, signed builds and independent security review are not part of this build.</li>
        </ul>
      </Card>
    </div>
  )
}
