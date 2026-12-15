import { useEffect, useState, type ChangeEvent, type ReactNode } from 'react'

import { approvalsNeeded, isSatisfied, tierForRequest } from '../core/approval'
import type { RestorePlan } from '../core/backup'
import { service } from '../state/useOperations'
import { useOperations } from '../state/useOperations'
import type {
  ApprovalAction,
  ApprovalStatus,
  ApprovalTier,
  AuditSource,
  CaptureKind,
  Draft,
  NetworkMode,
  Role,
  TaskStatus,
} from '../core/types'

type Tab = 'overview' | 'capture' | 'tasks' | 'approvals' | 'drafts' | 'evidence' | 'backup' | 'settings'
type Notice = { kind: 'info' | 'error'; text: string }
type Run = (successText: string, fn: () => unknown) => boolean
type Tone = 'neutral' | 'good' | 'warn' | 'bad' | 'accent'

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
const TASK_STATUSES: TaskStatus[] = ['open', 'in-review', 'approved', 'done', 'blocked']

const ROLE_LABELS: Record<Role, string> = {
  owner: 'Owner',
  'co-owner': 'Co-owner',
  salesperson: 'Salesperson',
  'stock-operator': 'Stock operator',
}

const ACTION_LABELS: Record<ApprovalAction, string> = {
  'send-message': 'Send message',
  'adjust-stock': 'Adjust stock',
  'delete-record': 'Delete record',
  'export-data': 'Export data',
  'change-policy': 'Change approval policy',
}

const TASK_STATUS_LABELS: Record<TaskStatus, string> = {
  open: 'Open',
  'in-review': 'In review',
  approved: 'Approved',
  done: 'Done',
  blocked: 'Blocked',
}

const CAPTURE_KIND_LABELS: Record<CaptureKind, string> = {
  message: 'Message',
  screenshot: 'Screenshot note',
  'low-stock': 'Low stock',
}

const TIER_LABELS: Record<ApprovalTier, string> = {
  auto: 'Auto',
  review: 'Review',
  dual: 'Dual',
}

const NETWORK_MODE_LABELS: Record<NetworkMode, string> = {
  'local-only': 'Local-only',
  'opt-in': 'Opt-in network',
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function taskTone(status: TaskStatus): Tone {
  if (status === 'done') return 'good'
  if (status === 'blocked') return 'bad'
  if (status === 'in-review') return 'warn'
  if (status === 'approved') return 'accent'
  return 'neutral'
}

function draftTone(status: Draft['status']): Tone {
  if (status === 'sent') return 'good'
  if (status === 'blocked' || status === 'failed') return 'bad'
  if (status === 'queued') return 'warn'
  if (status === 'approved') return 'accent'
  return 'neutral'
}

function approvalTone(status: ApprovalStatus): Tone {
  if (status === 'executed' || status === 'approved') return 'good'
  if (status === 'rejected') return 'bad'
  return 'warn'
}

function tierTone(tier: ApprovalTier): Tone {
  if (tier === 'dual') return 'warn'
  if (tier === 'review') return 'accent'
  return 'neutral'
}

function captureTone(kind: CaptureKind): Tone {
  if (kind === 'low-stock') return 'warn'
  if (kind === 'message') return 'accent'
  return 'neutral'
}

function sourceTone(source: AuditSource): Tone {
  if (source === 'provider') return 'warn'
  if (source === 'restore') return 'accent'
  return 'neutral'
}

function Card({ title, subtitle, children }: { title: string; subtitle?: string; children: ReactNode }) {
  return (
    <section className="card">
      <header className="card-head">
        <h2>{title}</h2>
        {subtitle && <p>{subtitle}</p>}
      </header>
      <div className="card-body">{children}</div>
    </section>
  )
}

function Badge({ children, tone = 'neutral' }: { children: ReactNode; tone?: Tone }) {
  return <span className={`badge badge-${tone}`}>{children}</span>
}

function TableScroll({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="table-scroll" role="region" aria-label={label} tabIndex={0}>
      {children}
    </div>
  )
}

function EmptyState({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="empty-state">
      <p className="empty-title">{title}</p>
      {children && <p className="empty-body">{children}</p>}
    </div>
  )
}

function FieldError({ id, children }: { id: string; children: ReactNode }) {
  return (
    <span className="field-error" id={id} role="alert">
      {children}
    </span>
  )
}

function Spinner() {
  return <span className="spinner" aria-hidden="true" />
}

function Toast({ notice, onDismiss }: { notice: Notice; onDismiss: () => void }) {
  return (
    <div className={`toast toast-${notice.kind}`} role={notice.kind === 'error' ? 'alert' : 'status'}>
      <span className="toast-text">{notice.text}</span>
      <button className="toast-close" onClick={onDismiss} type="button" aria-label="Dismiss notification">
        ×
      </button>
    </div>
  )
}

export function App() {
  // Subscribing re-renders the tree on every audited store transaction.
  useOperations((slice) => slice.version)
  const state = service.store.getState()
  const [tab, setTab] = useState<Tab>('overview')
  const [selectedActorId, setSelectedActorId] = useState('')
  const [notice, setNotice] = useState<Notice | null>(null)

  useEffect(() => {
    if (!notice || notice.kind === 'error') return
    const timer = window.setTimeout(() => setNotice(null), 6000)
    return () => window.clearTimeout(timer)
  }, [notice])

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
      return true
    } catch (error) {
      notify('error', message(error))
      return false
    }
  }

  const actorName = state.actors.find((actor) => actor.id === actorId)?.name ?? 'Select an actor'

  if (state.workspaces.length === 0) {
    return (
      <div className="app-shell onboarding-shell">
        <Onboarding notify={notify} />
        {notice && <Toast notice={notice} onDismiss={() => setNotice(null)} />}
      </div>
    )
  }

  return (
    <div className="app-shell">
      <a className="skip-link" href="#main">
        Skip to content
      </a>
      <header className="topbar">
        <div className="brand">
          <div className="brand-mark" aria-hidden="true">
            N
          </div>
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
                  {actor.name} · {ROLE_LABELS[actor.role]}
                </option>
              ))}
            </select>
          </label>
          <Badge tone={state.settings.networkMode === 'local-only' ? 'good' : 'warn'}>
            {NETWORK_MODE_LABELS[state.settings.networkMode]}
          </Badge>
        </div>
      </header>

      <nav className="tabs" aria-label="Sections">
        {TABS.map((item) => (
          <button
            key={item.id}
            className="tab"
            onClick={() => setTab(item.id)}
            type="button"
            aria-current={tab === item.id ? 'page' : undefined}
          >
            {item.label}
          </button>
        ))}
      </nav>

      <main className="content" id="main" tabIndex={-1}>
        {tab === 'overview' && <Overview actorId={actorId} actorName={actorName} run={run} />}
        {tab === 'capture' && <CaptureView actorId={actorId} actors={state.actors} run={run} />}
        {tab === 'tasks' && <TasksView actorId={actorId} actors={state.actors} run={run} />}
        {tab === 'approvals' && <ApprovalsView actorId={actorId} actors={state.actors} notify={notify} />}
        {tab === 'drafts' && <DraftsView actorId={actorId} notify={notify} />}
        {tab === 'evidence' && <EvidenceView />}
        {tab === 'backup' && <BackupView actorId={actorId} run={run} notify={notify} />}
        {tab === 'settings' && <SettingsView actorId={actorId} run={run} notify={notify} />}
      </main>

      {notice && <Toast notice={notice} onDismiss={() => setNotice(null)} />}
    </div>
  )
}

function Onboarding({ notify }: { notify: (kind: Notice['kind'], text: string) => void }) {
  const [workspace, setWorkspace] = useState('My Wholesale')
  const [owner, setOwner] = useState('Owner')
  const [coOwner, setCoOwner] = useState('Co-owner')
  const [sales, setSales] = useState('Salesperson')
  const [stock, setStock] = useState('Stock operator')

  const workspaceError = workspace.trim().length === 0 ? 'Enter a workspace name.' : null
  const ownerError = owner.trim().length === 0 ? 'Enter a name for the owner.' : null
  const coOwnerError = coOwner.trim().length === 0 ? 'Enter a name for the co-owner.' : null
  const canCreate = !workspaceError && !ownerError && !coOwnerError

  const createWorkspace = () => {
    if (!canCreate) return
    try {
      service.bootstrap({ workspace, owner, coOwner, salesperson: sales, stockOperator: stock })
      notify('info', 'Workspace created. Add records and capture your first exception.')
    } catch (error) {
      notify('error', message(error))
    }
  }

  const loadDemo = () => {
    try {
      service.seedDemo()
      notify('info', 'Demo data loaded. Try Inbox → Tasks → Drafts → Approvals.')
    } catch (error) {
      notify('error', message(error))
    }
  }

  return (
    <div className="onboarding">
      <div className="onboarding-head">
        <div className="brand-mark large" aria-hidden="true">
          N
        </div>
        <h1>NexGPT Operations</h1>
        <p className="muted">A local-first workspace for wholesale exceptions, approvals and evidence.</p>
      </div>
      <Card title="Set up a workspace" subtitle="Roles follow least privilege. Nothing leaves this device unless you opt in.">
        <form
          className="form-grid"
          onSubmit={(event) => {
            event.preventDefault()
            createWorkspace()
          }}
        >
          <label>
            Workspace name
            <input
              value={workspace}
              onChange={(event) => setWorkspace(event.target.value)}
              aria-invalid={workspaceError ? true : undefined}
              aria-describedby={workspaceError ? 'workspace-error' : 'workspace-hint'}
            />
            <span className="hint" id="workspace-hint">
              Shown in the header and in every export.
            </span>
            {workspaceError && <FieldError id="workspace-error">{workspaceError}</FieldError>}
          </label>
          <label>
            Owner (approver)
            <input
              value={owner}
              onChange={(event) => setOwner(event.target.value)}
              aria-invalid={ownerError ? true : undefined}
              aria-describedby={ownerError ? 'owner-error' : undefined}
            />
            <span className="hint">Can approve, execute and change settings.</span>
            {ownerError && <FieldError id="owner-error">{ownerError}</FieldError>}
          </label>
          <label>
            Co-owner (approver)
            <input
              value={coOwner}
              onChange={(event) => setCoOwner(event.target.value)}
              aria-invalid={coOwnerError ? true : undefined}
              aria-describedby={coOwnerError ? 'co-owner-error' : undefined}
            />
            <span className="hint">Second approver for dual-control actions.</span>
            {coOwnerError && <FieldError id="co-owner-error">{coOwnerError}</FieldError>}
          </label>
          <label>
            Salesperson
            <input value={sales} onChange={(event) => setSales(event.target.value)} />
            <span className="hint">Can draft replies and request sends.</span>
          </label>
          <label>
            Stock operator
            <input value={stock} onChange={(event) => setStock(event.target.value)} />
            <span className="hint">Can request stock adjustments and log low stock.</span>
          </label>
          <div className="row gap wrap form-actions wide">
            <button
              className="primary"
              type="submit"
              disabled={!canCreate}
              title={!canCreate ? 'Fill in the workspace and approver names first.' : undefined}
            >
              Create workspace
            </button>
            <button type="button" onClick={loadDemo}>
              Load demo data
            </button>
            {!canCreate && <span className="hint">Workspace, owner and co-owner names are required.</span>}
          </div>
        </form>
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
  const recent = service.timeline().slice(-5).reverse()

  return (
    <div className="stack">
      <div className="stat-grid">
        <div className="stat">
          <span className="stat-label">Customers</span>
          <strong className="stat-value">{state.customers.length}</strong>
        </div>
        <div className="stat">
          <span className="stat-label">Stock items</span>
          <strong className="stat-value">{state.stock.length}</strong>
        </div>
        <div className="stat">
          <span className="stat-label">Open tasks</span>
          <strong className="stat-value">{openTasks.length}</strong>
        </div>
        <div className="stat">
          <span className="stat-label">Pending approvals</span>
          <strong className="stat-value">{pending.length}</strong>
        </div>
      </div>

      <Card title="Primary workflow" subtitle={`Acting as ${actorName}`}>
        <ol className="steps">
          <li>
            Capture a message, screenshot note or low-stock event in <strong>Inbox</strong>.
          </li>
          <li>Convert it into an owned task; exceptions can be detected automatically.</li>
          <li>Prepare a reply with the offline AI draft — its inputs and confidence are shown.</li>
          <li>
            Request approval. Nothing is sent until an approver acts in <strong>Approvals</strong>.
          </li>
          <li>
            Review the append-only <strong>Evidence</strong> timeline and export a validated backup.
          </li>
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
          <EmptyState title="No stock exceptions">All monitored items are above their reorder level.</EmptyState>
        ) : (
          <TableScroll label="Stock exceptions">
            <table className="table">
              <thead>
                <tr>
                  <th scope="col">SKU</th>
                  <th scope="col">Item</th>
                  <th scope="col" className="num">
                    Qty
                  </th>
                  <th scope="col" className="num">
                    Reorder at
                  </th>
                </tr>
              </thead>
              <tbody>
                {low.map((item) => (
                  <tr key={item.id}>
                    <td>
                      <code>{item.sku}</code>
                    </td>
                    <td>{item.name}</td>
                    <td className="num">{item.quantity}</td>
                    <td className="num">{item.reorderLevel}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableScroll>
        )}
      </Card>

      <Card title="Recent activity" subtitle="The latest entries in the append-only evidence timeline.">
        {recent.length === 0 ? (
          <EmptyState title="No activity yet">Every capture, task change and approval will be listed here.</EmptyState>
        ) : (
          <ul className="activity">
            {recent.map((entry) => (
              <li key={entry.seq}>
                <time dateTime={new Date(entry.at).toISOString()}>{new Date(entry.at).toLocaleString()}</time>
                <span>
                  <code>{entry.action}</code> <span className="muted">{entry.detail}</span>
                </span>
                <Badge tone={sourceTone(entry.source)}>{entry.source}</Badge>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  )
}

interface ActorLike {
  id: string
  name: string
  role: Role
}

function CaptureView({ actorId, actors, run }: { actorId: string; actors: ActorLike[]; run: Run }) {
  const state = service.store.getState()
  const [kind, setKind] = useState<CaptureKind>('message')
  const [source, setSource] = useState('WhatsApp (synthetic)')
  const [content, setContent] = useState('')
  const [attachment, setAttachment] = useState('')
  const [selectedOwnerId, setSelectedOwnerId] = useState(actorId)
  const [touched, setTouched] = useState(false)
  const ownerId = actors.some((actor) => actor.id === selectedOwnerId) ? selectedOwnerId : actorId
  const contentError = touched && content.trim().length === 0 ? 'Describe what happened before recording.' : null

  return (
    <div className="stack">
      <Card title="Record an incoming event" subtitle="Screenshots are stored as metadata only in this build.">
        <div className="form-grid">
          <label>
            Type
            <select value={kind} onChange={(event) => setKind(event.target.value as CaptureKind)}>
              <option value="message">Message</option>
              <option value="screenshot">Screenshot note</option>
              <option value="low-stock">Low-stock event</option>
            </select>
          </label>
          <label>
            Source
            <input value={source} onChange={(event) => setSource(event.target.value)} />
          </label>
          <label className="wide">
            Content
            <textarea
              value={content}
              rows={3}
              onChange={(event) => setContent(event.target.value)}
              onBlur={() => setTouched(true)}
              placeholder="Paste the message or describe the observed event"
              aria-invalid={contentError ? true : undefined}
              aria-describedby={contentError ? 'capture-content-error' : undefined}
            />
            {contentError && <FieldError id="capture-content-error">{contentError}</FieldError>}
          </label>
          <label>
            Screenshot filename (optional)
            <input value={attachment} onChange={(event) => setAttachment(event.target.value)} />
            <span className="hint">Metadata only; no image bytes are stored.</span>
          </label>
          <label>
            Task owner
            <select value={ownerId} onChange={(event) => setSelectedOwnerId(event.target.value)}>
              {actors.map((actor) => (
                <option key={actor.id} value={actor.id}>
                  {actor.name}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="row gap wrap">
          <button
            className="primary"
            type="button"
            disabled={content.trim().length === 0}
            title={content.trim().length === 0 ? 'Enter content first' : undefined}
            onClick={() => {
              const recorded = run('Capture recorded and task created', () => {
                const capture = service.recordCapture(
                  kind,
                  source,
                  content,
                  actorId,
                  attachment ? { name: attachment, mimeType: 'application/octet-stream', size: 0 } : undefined,
                )
                service.createTaskFromCapture(capture.id, ownerId, actorId)
              })
              if (recorded) {
                setContent('')
                setAttachment('')
                setTouched(false)
              }
            }}
          >
            Record capture &amp; create task
          </button>
          {content.trim().length === 0 && <span className="hint">Enter the observed message or event to enable recording.</span>}
        </div>
      </Card>

      <Card title="Recent captures" subtitle="Every capture and task creation is written to the evidence timeline.">
        {state.captures.length === 0 ? (
          <EmptyState title="No captures yet">Recorded messages, screenshot notes and stock events will appear here.</EmptyState>
        ) : (
          <>
            <TableScroll label="Recent captures">
              <table className="table">
                <thead>
                  <tr>
                    <th scope="col">When</th>
                    <th scope="col">Type</th>
                    <th scope="col">Source</th>
                    <th scope="col">Content</th>
                  </tr>
                </thead>
                <tbody>
                  {state.captures
                    .slice()
                    .reverse()
                    .slice(0, 20)
                    .map((capture) => (
                      <tr key={capture.id}>
                        <td className="nowrap">{new Date(capture.capturedAt).toLocaleString()}</td>
                        <td>
                          <Badge tone={captureTone(capture.kind)}>{CAPTURE_KIND_LABELS[capture.kind]}</Badge>
                        </td>
                        <td>{capture.source}</td>
                        <td>
                          {capture.content}
                          {capture.attachment && <div className="muted small">Attachment: {capture.attachment.name}</div>}
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </TableScroll>
            {state.captures.length > 20 && (
              <p className="hint">Showing the 20 most recent of {state.captures.length} captures.</p>
            )}
          </>
        )}
      </Card>
    </div>
  )
}

function TasksView({ actorId, actors, run }: { actorId: string; actors: ActorLike[]; run: Run }) {
  const state = service.store.getState()
  const [ownerByTask, setOwnerByTask] = useState<Record<string, string>>({})
  const [statusFilter, setStatusFilter] = useState<'all' | TaskStatus>('all')
  const filtered = state.tasks.filter((task) => statusFilter === 'all' || task.status === statusFilter)

  return (
    <Card title="Tasks" subtitle="Assign an owner and update status. Changes are audited with before/after values.">
      <div className="toolbar">
        <label className="inline-field">
          Filter by status
          <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value as 'all' | TaskStatus)}>
            <option value="all">All statuses</option>
            {TASK_STATUSES.map((status) => (
              <option key={status} value={status}>
                {TASK_STATUS_LABELS[status]}
              </option>
            ))}
          </select>
        </label>
        <Badge>
          {filtered.length} of {state.tasks.length} shown
        </Badge>
      </div>
      {state.tasks.length === 0 ? (
        <EmptyState title="No tasks yet">Record a capture or detect stock exceptions to create the first task.</EmptyState>
      ) : filtered.length === 0 ? (
        <EmptyState title="No tasks match this filter">
          <button type="button" onClick={() => setStatusFilter('all')}>
            Clear filter
          </button>
        </EmptyState>
      ) : (
        <TableScroll label="Tasks">
          <table className="table">
            <thead>
              <tr>
                <th scope="col">Task</th>
                <th scope="col">Owner</th>
                <th scope="col">Status</th>
                <th scope="col">Source</th>
                <th scope="col">Action</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((task) => {
                const owner = ownerByTask[task.id] ?? task.ownerId
                return (
                  <tr key={task.id}>
                    <td>
                      <strong>{task.title}</strong>
                      <div className="muted small">{task.detail}</div>
                    </td>
                    <td>
                      <select
                        aria-label={`Owner for ${task.title}`}
                        value={owner}
                        onChange={(event) =>
                          setOwnerByTask((prev) => ({ ...prev, [task.id]: event.target.value }))
                        }
                      >
                        {actors.map((actor) => (
                          <option key={actor.id} value={actor.id}>
                            {actor.name}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td>
                      <div className="cell-stack">
                        <Badge tone={taskTone(task.status)}>{TASK_STATUS_LABELS[task.status]}</Badge>
                        <select
                          aria-label={`Status for ${task.title}`}
                          value={task.status}
                          onChange={(event) =>
                            run('Task status updated', () =>
                              service.setTaskStatus(task.id, event.target.value as TaskStatus, actorId),
                            )
                          }
                        >
                          {TASK_STATUSES.map((status) => (
                            <option key={status} value={status}>
                              {TASK_STATUS_LABELS[status]}
                            </option>
                          ))}
                        </select>
                      </div>
                    </td>
                    <td>
                      {task.sourceCaptureId ? <Badge tone="accent">Evidence linked</Badge> : <span className="muted small">Manual</span>}
                    </td>
                    <td>
                      <div className="row gap wrap">
                        <button
                          type="button"
                          disabled={owner === task.ownerId}
                          title={owner === task.ownerId ? 'The owner is unchanged' : undefined}
                          onClick={() => run('Owner assigned', () => service.assignTask(task.id, owner, actorId))}
                        >
                          Assign
                        </button>
                        {task.status !== 'done' && (
                          <button
                            className="primary"
                            type="button"
                            onClick={() => run('Task marked done', () => service.setTaskStatus(task.id, 'done', actorId))}
                          >
                            Done
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </TableScroll>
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
  const [confirmingReject, setConfirmingReject] = useState<string | null>(null)
  const actor = actors.find((candidate) => candidate.id === actorId)
  const canApprove = actor?.role === 'owner' || actor?.role === 'co-owner'
  const resolved = state.approvals
    .filter((request) => request.status === 'executed' || request.status === 'rejected')
    .slice()
    .sort((a, b) => (b.resolvedAt ?? b.createdAt) - (a.resolvedAt ?? a.createdAt))
    .slice(0, 5)

  const targetLabel = (targetId: string) =>
    state.drafts.find((draft) => draft.id === targetId)?.body.slice(0, 60) ??
    state.tasks.find((task) => task.id === targetId)?.title ??
    state.customers.find((customer) => customer.id === targetId)?.name ??
    targetId

  return (
    <div className="stack">
      <Card
        title="Approval inbox"
        subtitle="You cannot approve your own request. Dual-control actions need two distinct approvers."
      >
        {!canApprove && (
          <p className="notice-line" role="status">
            You are acting as {actor ? ROLE_LABELS[actor.role] : 'an unknown role'}. Only owners and co-owners can approve
            or execute requests.
          </p>
        )}
        {pending.length === 0 ? (
          <EmptyState title="No pending approvals">
            Create a draft in “Drafts &amp; send” or request a stock change to start an approval.
          </EmptyState>
        ) : (
          <ul className="approval-list">
            {pending.map((request) => {
              const satisfied = isSatisfied(request, state.settings.policy)
              const tier = tierForRequest(request, state.settings.policy)
              const needed = approvalsNeeded(tier)
              const approverNames = request.approvals.map(
                (id) => actors.find((candidate) => candidate.id === id)?.name ?? id,
              )
              const requesterName = actors.find((candidate) => candidate.id === request.requestedBy)?.name ?? request.requestedBy
              const alreadyApproved = request.approvals.includes(actorId)
              const ownRequest = request.requestedBy === actorId
              const busy = busyRequests.includes(request.id)
              const approvalReason = !canApprove
                ? 'Only owners and co-owners can approve.'
                : request.status !== 'pending'
                  ? 'This request is already resolved.'
                  : ownRequest
                    ? 'You cannot approve your own request.'
                    : alreadyApproved
                      ? 'You already approved this request.'
                      : null
              const remaining = Math.max(0, needed - request.approvals.length)
              const executeReason = !canApprove
                ? 'Only owners and co-owners can execute.'
                : !satisfied
                  ? `Needs ${remaining} more approval${remaining === 1 ? '' : 's'}.`
                  : busy
                    ? 'Executing…'
                    : null

              return (
                <li className="approval" key={request.id}>
                  <div className="approval-head">
                    <div>
                      <h3>{ACTION_LABELS[request.action]}</h3>
                      <p className="muted small">
                        {targetLabel(request.targetId)} · requested by {requesterName}
                      </p>
                    </div>
                    <div className="badge-row">
                      <Badge tone={tierTone(tier)}>{tier === 'dual' ? 'Dual approval' : `${TIER_LABELS[tier]} approval`}</Badge>
                      {satisfied && <Badge tone="good">Ready to execute</Badge>}
                      {request.status === 'approved' && <Badge tone="good">Approved</Badge>}
                    </div>
                  </div>
                  {tier === 'dual' && (
                    <p className="hint">
                      Dual control: two different approvers must approve before this request can execute.
                    </p>
                  )}
                  <div className="approval-progress">
                    <span className="progress-label">
                      {request.approvals.length} of {needed} approvals
                    </span>
                    <div
                      className="progress-track"
                      role="progressbar"
                      aria-valuemin={0}
                      aria-valuemax={Math.max(needed, 1)}
                      aria-valuenow={Math.min(request.approvals.length, Math.max(needed, 1))}
                      aria-label="Approvals received"
                    >
                      <span
                        className="progress-fill"
                        style={{ width: `${needed === 0 ? 100 : Math.min(100, (request.approvals.length / needed) * 100)}%` }}
                      />
                    </div>
                    <span className="muted small">
                      {approverNames.length > 0 ? `Approved by ${approverNames.join(', ')}` : 'No approvals yet'}
                    </span>
                  </div>
                  <div className="approval-actions">
                    <div className="row gap wrap">
                      <button
                        type="button"
                        disabled={Boolean(approvalReason)}
                        onClick={() => {
                          try {
                            const result = service.approve(request.id, actorId, actorId)
                            notify(
                              'info',
                              result.satisfied ? 'Approval satisfied — execute it now' : 'Approval recorded; more approvals needed',
                            )
                          } catch (error) {
                            notify('error', message(error))
                          }
                        }}
                      >
                        Approve
                      </button>
                      {confirmingReject === request.id ? (
                        <span className="confirm-inline" role="group" aria-label="Confirm rejection">
                          <button
                            type="button"
                            className="danger"
                            onClick={() => {
                              setConfirmingReject(null)
                              try {
                                service.reject(request.id, actorId, actorId)
                                notify('info', 'Request rejected')
                              } catch (error) {
                                notify('error', message(error))
                              }
                            }}
                          >
                            Confirm reject
                          </button>
                          <button type="button" onClick={() => setConfirmingReject(null)}>
                            Cancel
                          </button>
                        </span>
                      ) : (
                        <button
                          type="button"
                          disabled={Boolean(approvalReason)}
                          onClick={() => setConfirmingReject(request.id)}
                        >
                          Reject…
                        </button>
                      )}
                      <button
                        className="primary"
                        type="button"
                        disabled={Boolean(executeReason)}
                        aria-busy={busy}
                        onClick={() => {
                          setBusyRequests((current) => [...current, request.id])
                          Promise.resolve(service.executeApproval(request.id, actorId))
                            .then((result) => notify(result.ok ? 'info' : 'error', result.detail))
                            .catch((error) => notify('error', message(error)))
                            .finally(() =>
                              setBusyRequests((current) => current.filter((id) => id !== request.id)),
                            )
                        }}
                      >
                        {busy ? (
                          <>
                            <Spinner /> Executing…
                          </>
                        ) : (
                          'Execute'
                        )}
                      </button>
                    </div>
                    {approvalReason && <p className="hint">{approvalReason}</p>}
                    {executeReason && executeReason !== 'Executing…' && <p className="hint">{executeReason}</p>}
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </Card>

      <Card title="Recently decided" subtitle="Resolved requests stay visible; the evidence timeline keeps the full record.">
        {resolved.length === 0 ? (
          <EmptyState title="Nothing decided yet">Approved, rejected and executed requests will appear here.</EmptyState>
        ) : (
          <ul className="decided-list">
            {resolved.map((request) => (
              <li className="decided-item" key={request.id}>
                <span>
                  <strong>{ACTION_LABELS[request.action]}</strong>{' '}
                  <span className="muted small">{targetLabel(request.targetId)}</span>
                </span>
                <span className="row gap">
                  <Badge tone={approvalTone(request.status)}>{request.status}</Badge>
                  <span className="muted small">{new Date(request.resolvedAt ?? request.createdAt).toLocaleString()}</span>
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  )
}

interface SuggestionView {
  text: string
  provider: string
  model: string
  confidence: number
  inputs: string[]
  note: string
  networkUsed: boolean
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
  const [suggestion, setSuggestion] = useState<SuggestionView | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const generate = async () => {
    setBusy(true)
    setError(null)
    try {
      const customer = state.customers.find((item) => item.id === customerId)
      const result = await service.createDraftFromSuggestion(
        { captureText, customerName: customer?.name, tone: 'polite' },
        actorId,
        { channel, customerId: customerId || undefined, to },
      )
      setSuggestion({
        text: result.suggestion.text,
        provider: result.suggestion.provider,
        model: result.suggestion.model,
        confidence: result.suggestion.confidence,
        inputs: result.suggestion.inputs,
        note: result.suggestion.note,
        networkUsed: result.suggestion.networkUsed,
      })
    } catch (caught) {
      setSuggestion(null)
      setError(message(caught))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="stack">
      <Card title="Prepare a reply" subtitle="The offline provider shows its inputs and confidence. Nothing is auto-sent.">
        <div className="form-grid">
          <label className="wide">
            Capture text
            <textarea rows={3} value={captureText} onChange={(event) => setCaptureText(event.target.value)} />
          </label>
          <label>
            Customer
            <select value={customerId} onChange={(event) => setCustomerId(event.target.value)}>
              <option value="">None</option>
              {state.customers.map((customer) => (
                <option key={customer.id} value={customer.id}>
                  {customer.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Channel
            <select value={channel} onChange={(event) => setChannel(event.target.value as Draft['channel'])}>
              <option value="internal">Internal / demo (no real message)</option>
              <option value="click-to-chat">Click-to-chat hand-off</option>
              <option value="whatsapp">Official boundary (blocked locally)</option>
            </select>
          </label>
          <label>
            Recipient (for click-to-chat)
            <input value={to} onChange={(event) => setTo(event.target.value)} placeholder="919999999999" />
          </label>
        </div>
        <div className="row gap wrap">
          <button className="primary" type="button" disabled={busy || captureText.trim().length === 0} onClick={generate}>
            {busy ? (
              <>
                <Spinner /> Generating…
              </>
            ) : (
              'Generate offline draft'
            )}
          </button>
          {captureText.trim().length === 0 && <span className="hint">Enter capture text to generate a draft.</span>}
        </div>
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        {suggestion && (
          <div className="suggestion">
            <p className="suggestion-text">{suggestion.text}</p>
            <dl className="meta-grid">
              <div>
                <dt>Provider</dt>
                <dd>{suggestion.provider}</dd>
              </div>
              <div>
                <dt>Model</dt>
                <dd>{suggestion.model}</dd>
              </div>
              <div>
                <dt>Confidence</dt>
                <dd>{Math.round(suggestion.confidence * 100)}%</dd>
              </div>
              <div>
                <dt>Inputs used</dt>
                <dd>{suggestion.inputs.join(', ')}</dd>
              </div>
            </dl>
            <p className="hint">{suggestion.note}</p>
            {suggestion.networkUsed && <Badge tone="warn">Network used</Badge>}
          </div>
        )}
      </Card>

      <Card title="Drafts & delivery" subtitle="A send requires a satisfied approval. Repeated sends with the same key are ignored.">
        {state.drafts.length === 0 ? (
          <EmptyState title="No drafts yet">Generate an offline draft above; it will appear here for approval.</EmptyState>
        ) : (
          <TableScroll label="Drafts and delivery">
            <table className="table">
              <thead>
                <tr>
                  <th scope="col">Draft</th>
                  <th scope="col">Channel</th>
                  <th scope="col">Status</th>
                  <th scope="col">Delivery</th>
                  <th scope="col">Action</th>
                </tr>
              </thead>
              <tbody>
                {state.drafts
                  .slice()
                  .reverse()
                  .map((draft) => {
                    const delivery = state.deliveries.find((item) => item.draftId === draft.id)
                    const pending = state.approvals.find(
                      (item) =>
                        item.action === 'send-message' &&
                        item.targetId === draft.id &&
                        (item.status === 'pending' || (item.status === 'approved' && !item.executedAt)),
                    )
                    const reason = delivery ? 'Already delivered' : pending ? 'Approval pending' : null
                    return (
                      <tr key={draft.id}>
                        <td className="draft-body">
                          {draft.body}
                          {draft.to && <div className="muted small">To: {draft.to}</div>}
                        </td>
                        <td>
                          <Badge>{draft.channel}</Badge>
                        </td>
                        <td>
                          <Badge tone={draftTone(draft.status)}>{draft.status}</Badge>
                        </td>
                        <td>
                          {delivery ? (
                            <span>
                              <Badge
                                tone={
                                  delivery.status === 'sent'
                                    ? 'good'
                                    : delivery.status === 'failed' || delivery.status === 'blocked'
                                      ? 'bad'
                                      : 'warn'
                                }
                              >
                                {delivery.status}
                                {delivery.demo ? ' (demo)' : ''}
                              </Badge>
                              <div className="muted small">{delivery.provider}</div>
                            </span>
                          ) : (
                            <span className="muted small">Not sent</span>
                          )}
                        </td>
                        <td>
                          <div className="row gap wrap">
                            <button
                              type="button"
                              disabled={Boolean(reason)}
                              title={reason ?? undefined}
                              onClick={() => {
                                try {
                                  const result = service.requestApproval('send-message', draft.id, actorId, actorId, {
                                    body: draft.body,
                                    to: draft.to,
                                    channel: draft.channel,
                                  })
                                  notify(
                                    'info',
                                    result.request ? 'Send approval requested' : 'No approval needed (auto tier)',
                                  )
                                } catch (caught) {
                                  notify('error', message(caught))
                                }
                              }}
                            >
                              Request send approval
                            </button>
                            {reason && <span className="hint">{reason}</span>}
                          </div>
                        </td>
                      </tr>
                    )
                  })}
              </tbody>
            </table>
          </TableScroll>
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
      <div className="toolbar">
        <label className="inline-field">
          Filter by record
          <select value={target} onChange={(event: ChangeEvent<HTMLSelectElement>) => setTarget(event.target.value)}>
            <option value="">All records</option>
            {[...state.tasks, ...state.drafts, ...state.customers].map((item) => (
              <option key={item.id} value={item.id}>
                {item.id} — {'title' in item ? item.title : 'body' in item ? item.body.slice(0, 30) : item.name}
              </option>
            ))}
          </select>
        </label>
        <Badge>{entries.length} entries</Badge>
      </div>
      {entries.length === 0 ? (
        <EmptyState title="No evidence for this filter">
          {target ? 'Choose another record or clear the filter.' : 'Changes will be recorded here as they happen.'}
        </EmptyState>
      ) : (
        <TableScroll label="Evidence timeline">
          <table className="table">
            <thead>
              <tr>
                <th scope="col">#</th>
                <th scope="col">When</th>
                <th scope="col">Action</th>
                <th scope="col">Actor</th>
                <th scope="col">Source</th>
                <th scope="col">Detail</th>
              </tr>
            </thead>
            <tbody>
              {entries.map((entry) => (
                <tr key={entry.seq}>
                  <td className="num">{entry.seq}</td>
                  <td className="nowrap">{new Date(entry.at).toLocaleString()}</td>
                  <td>
                    <code>{entry.action}</code>
                  </td>
                  <td>{state.actors.find((actor) => actor.id === entry.actorId)?.name ?? entry.actorId}</td>
                  <td>
                    <Badge tone={sourceTone(entry.source)}>{entry.source}</Badge>
                  </td>
                  <td>{entry.detail}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
      )}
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
  const [confirmingRestore, setConfirmingRestore] = useState(false)
  const [confirmingClear, setConfirmingClear] = useState(false)
  const [clearText, setClearText] = useState('')

  const loadFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    if (!file) return
    setText(await file.text())
    setPlan(null)
    setConfirmingRestore(false)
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
        <div>
          <button className="primary" type="button" onClick={exportNow}>
            Download backup JSON
          </button>
        </div>
      </Card>

      <Card title="Restore" subtitle="Dry-run first: the plan shows per-domain counts before anything is replaced.">
        <div className="row gap wrap">
          <label className="file-field">
            Backup file
            <input type="file" accept="application/json" onChange={loadFile} />
          </label>
          <button
            type="button"
            disabled={!text}
            title={!text ? 'Paste a backup or choose a file first' : undefined}
            onClick={() => {
              setPlan(service.restoreFromJson(text, actorId, false))
              setConfirmingRestore(false)
            }}
          >
            Dry-run restore
          </button>
          <button
            className="primary"
            type="button"
            disabled={!text || !plan?.ok || confirmingRestore}
            title={!text ? 'Paste a backup or choose a file first' : !plan?.ok ? 'Run a validating dry-run first' : undefined}
            onClick={() => setConfirmingRestore(true)}
          >
            Apply verified restore
          </button>
        </div>
        {!text && <p className="hint">Paste a backup document or choose a file to enable the dry-run.</p>}
        {text && !plan && <p className="hint">Run a dry-run to validate the document before applying it.</p>}
        <label className="wide">
          Backup JSON
          <textarea
            rows={6}
            value={text}
            onChange={(event) => {
              setText(event.target.value)
              setPlan(null)
              setConfirmingRestore(false)
            }}
            placeholder="Paste a backup document or choose a file"
          />
        </label>
        {plan && (
          <div className={plan.ok ? 'plan plan-ok' : 'plan plan-bad'}>
            <div className="row gap wrap">
              <strong>{plan.ok ? 'Validated — safe to apply' : 'Restore blocked'}</strong>
              <Badge tone={plan.checksumValid ? 'good' : 'bad'}>
                {plan.checksumValid ? 'Checksum verified' : 'Checksum not verified'}
              </Badge>
            </div>
            {plan.errors.length > 0 && (
              <ul>
                {plan.errors.map((error) => (
                  <li key={error}>{error}</li>
                ))}
              </ul>
            )}
            <TableScroll label="Restore plan summary">
              <table className="table compact">
                <thead>
                  <tr>
                    <th scope="col">Domain</th>
                    <th scope="col" className="num">
                      Current
                    </th>
                    <th scope="col" className="num">
                      From backup
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {plan.summary.map((row) => (
                    <tr key={row.domain}>
                      <td>{row.domain}</td>
                      <td className="num">{row.before}</td>
                      <td className="num">{row.after}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableScroll>
          </div>
        )}
        {confirmingRestore && plan?.ok && (
          <div className="confirm-panel" role="alertdialog" aria-labelledby="restore-confirm-title">
            <h3 id="restore-confirm-title">Replace all current data?</h3>
            <p className="hint">
              The verified backup replaces the workspace, records and settings on this device. Export the current state
              first if you may need it later.
            </p>
            <div className="row gap wrap">
              <button
                className="danger"
                type="button"
                onClick={() => {
                  const result = service.restoreFromJson(text, actorId, true)
                  notify(result.ok ? 'info' : 'error', result.ok ? 'Verified backup restored' : result.errors.join('; '))
                  setConfirmingRestore(false)
                  if (result.ok) setPlan(null)
                }}
              >
                Replace data
              </button>
              <button type="button" onClick={() => setConfirmingRestore(false)}>
                Cancel
              </button>
            </div>
          </div>
        )}
      </Card>

      <Card title="Danger zone" subtitle="Deleting local data cannot be undone unless you have an exported backup.">
        <p className="hint">
          Deleting individual records is different: it goes through Approvals and requires two distinct approvers (dual
          control). This local reset is an immediate device action.
        </p>
        {!confirmingClear ? (
          <div>
            <button className="danger" type="button" onClick={() => setConfirmingClear(true)}>
              Clear all local data
            </button>
          </div>
        ) : (
          <div className="danger-zone" role="alertdialog" aria-labelledby="clear-title" aria-describedby="clear-desc">
            <h3 id="clear-title">Delete every local record?</h3>
            <p className="hint" id="clear-desc">
              This removes the workspace, actors, records, approvals and evidence from this device. It cannot be undone
              without a backup.
            </p>
            <label>
              Type CLEAR to confirm
              <input value={clearText} onChange={(event) => setClearText(event.target.value)} autoComplete="off" />
            </label>
            <div className="row gap wrap">
              <button
                className="danger"
                type="button"
                disabled={clearText !== 'CLEAR'}
                onClick={() => {
                  service.clearAll()
                  setConfirmingClear(false)
                  setClearText('')
                  notify('info', 'Local data cleared')
                }}
              >
                Delete everything
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmingClear(false)
                  setClearText('')
                }}
              >
                Cancel
              </button>
            </div>
          </div>
        )}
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
        <div className="row gap wrap">
          {(['local-only', 'opt-in'] as NetworkMode[]).map((mode) => (
            <button
              key={mode}
              className={state.settings.networkMode === mode ? 'primary' : ''}
              type="button"
              disabled={!isOwner}
              aria-pressed={state.settings.networkMode === mode}
              onClick={() => run(`Network mode set to ${mode}`, () => service.setNetworkMode(mode, actorId))}
            >
              {NETWORK_MODE_LABELS[mode]}
            </button>
          ))}
          <Badge tone={state.settings.networkMode === 'local-only' ? 'good' : 'warn'}>
            Current: {NETWORK_MODE_LABELS[state.settings.networkMode]}
          </Badge>
        </div>
        {!isOwner && <p className="hint">Only the workspace owner can change the network mode.</p>}
        <p className="muted small">Blocked outbound attempts: {summary.blockedAttempts}</p>
      </Card>

      <Card
        title="Approval policy"
        subtitle="Owner-only changes. Every tier change is itself a dual-approved action before it takes effect."
      >
        {!isOwner && <p className="notice-line">Only the workspace owner can request policy changes.</p>}
        <TableScroll label="Approval policy">
          <table className="table">
            <thead>
              <tr>
                <th scope="col">Action</th>
                <th scope="col">Current tier</th>
                <th scope="col">Propose change</th>
              </tr>
            </thead>
            <tbody>
              {ACTIONS.map((action) => (
                <tr key={action}>
                  <td>
                    <code>{action}</code>
                  </td>
                  <td>
                    <Badge tone={tierTone(state.settings.policy.tiers[action])}>
                      {TIER_LABELS[state.settings.policy.tiers[action]]}
                    </Badge>
                  </td>
                  <td>
                    <select
                      aria-label={`Proposed tier for ${action}`}
                      value={state.settings.policy.tiers[action]}
                      disabled={!isOwner}
                      onChange={(event) => {
                        try {
                          const result = service.requestPolicyChange(action, event.target.value as ApprovalTier, actorId)
                          notify(
                            'info',
                            result.request
                              ? 'Policy change requested — approve it twice in Approvals'
                              : 'No change needed',
                          )
                        } catch (caught) {
                          notify('error', message(caught))
                        }
                      }}
                    >
                      {TIERS.map((tier) => (
                        <option key={tier} value={tier}>
                          {TIER_LABELS[tier]}
                        </option>
                      ))}
                    </select>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
        <p className="hint">
          Policy changes appear in Approvals and require two distinct approvers. Deletion of a record is dual-controlled
          by default.
        </p>
      </Card>

      <Card title="Security & limits" subtitle="What this build does and does not claim.">
        <ul className="limits">
          <li>Adapters: {summary.adapters.join(', ')}. No provider credentials are configured.</li>
          <li>AI: {summary.aiProvider} — deterministic, offline, confidence below certainty.</li>
          <li>Not accounting software, not ERP, no autonomous sending, no guaranteed AI verdict.</li>
          <li>Local persistence is a reference store; a real pilot needs the sidecar store and a customer restore drill.</li>
          <li>
            Official WhatsApp adapter, Firebase rules, signed builds and independent security review are not part of
            this build.
          </li>
        </ul>
      </Card>
    </div>
  )
}
