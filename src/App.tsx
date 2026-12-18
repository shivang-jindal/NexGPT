import * as React from 'react';
import { Routes, Route, NavLink, Navigate, Link, useLocation } from 'react-router-dom';
import {
  Wand2,
  Radar as RadarIcon,
  Boxes,
  History,
  Layers,
  PlugZap,
  Send,
  Users,
  FileText,
  MessagesSquare,
  MessageSquare,
  MessageSquareReply,
  KeyRound,
  Globe,
  Workflow,
  ScrollText,
  AlertTriangle,
  FolderKanban,
  BookOpen,
  Compass,
  Settings,
  Lightbulb,
  Images,
  ClipboardList,
  Brain,
  LayoutDashboard,
  Command,
  ChevronRight,
  CheckCircle2,
  ShieldAlert,
  Sparkles,
  ShoppingCart,
} from 'lucide-react';
import {
  cn,
  Button,
  Badge,
  Overlays,
  useWorkOSStore,
  StatCard,
} from './shared';
import { TermsGate } from './modules/compliance/TermsGate';
import { useTermsAcceptance } from './modules/compliance/useTermsAcceptance';
import { BusinessOverviewPanel } from './modules/business/BusinessOverviewPanel';
import { DailyDigestPanel } from './modules/business/DailyDigestPanel';
import { WorkflowsPanel } from './modules/business/WorkflowsPanel';
import { OfficialMessagingPage } from './modules/whatsapp/pages/OfficialMessagingPage';
import { MessMapPage } from './modules/messmap/MessMapPage';
import { RadarPage } from './modules/radar/RadarPage';
import { MessMapCaptureModal } from './modules/messmap/MessMapCaptureModal';
import { RequirementsListPageContent } from './modules/radar/RequirementsListPageContent';
import { ProjectLayout } from './modules/projects/ProjectLayout';
import { ProjectOverviewTab } from './modules/projects/tabs/ProjectOverviewTab';
import { ProjectTasksTab } from './modules/projects/tabs/ProjectTasksTab';
import { ProjectRequirementsTab } from './modules/projects/tabs/ProjectRequirementsTab';
import { ProjectCapturesTab } from './modules/projects/tabs/ProjectCapturesTab';
import { ProjectContextTab } from './modules/projects/tabs/ProjectContextTab';
import { ProjectDecisionsTab } from './modules/projects/tabs/ProjectDecisionsTab';
import { ProjectBlockersTab } from './modules/projects/tabs/ProjectBlockersTab';
import { ProjectTimelineTab } from './modules/projects/tabs/ProjectTimelineTab';
import { ContextosPage } from './modules/contextos';
import { AutopsyPage } from './modules/autopsy/AutopsyPage';
import { LessonsPage } from './modules/autopsy/LessonsPage';
import { InsightsPage } from './modules/autopsy/InsightsPage';
import { SnapFlowPage } from './modules/snapflow';
import {
  InventoryPage,
  InventoryLogsPage,
  SetBuilderPage,
  RestockPage,
  WhatsAppConnectPage,
  CampaignsPage,
  AudiencePage,
  TemplatesPage,
  MessageLogsPage,
  FollowUpsPage,
  AIChatsPage,
  AIProvidersPage,
  AIWebClientsPage,
  AutomationRulesPage,
  AutomationLogsPage,
  OutOfStockPromptsPage,
} from './modules';
import { useWholesalerPersistence } from './store/workosStore';
import { NexGPTLogo, NexGPTMark } from './shared/components/brand/NexGPTLogo';
import { GeminiSidebar } from './shared/components/ai/GeminiSidebar';
import { GuidePage } from './modules/guide/GuidePage';
import { SettingsPage } from './modules/settings/SettingsPage';
import { useAuth, useUid, AuthProvider } from './modules/auth/authContext';
import { useCloudSync } from './modules/auth/useCloudSync';
import SignInScreen, { AuthBootScreen } from './modules/auth/SignInScreen';

/* ------------------------------------------------------------------ */
/* Navigation model                                                    */
/* ------------------------------------------------------------------ */

interface NavLinkDef {
  to: string;
  label: string;
  hint: string;
  icon: React.ReactNode;
}

interface NavGroup {
  title: string;
  items: NavLinkDef[];
}

/**
 * Navigation model.
 *
 * Every item gets its **own** icon on purpose. An earlier revision reused one
 * glyph per section (five `MessageCircle`s, three `Package`s), which turned the
 * sidebar into a wall of near-identical marks and gave no shape-based
 * wayfinding. Distinct silhouettes are what make a nav scannable.
 */
const NAV: NavGroup[] = [
  {
    title: 'Capture & Extract',
    items: [
      { to: '/capture', label: 'MessMap', hint: 'Capture page', icon: <Wand2 className="h-4 w-4" /> },
      { to: '/snapflow', label: 'SnapFlow', hint: 'Screenshot gallery', icon: <Images className="h-4 w-4" /> },
    ],
  },
  {
    title: 'Projects',
    items: [
      { to: '/projects', label: 'All projects', hint: 'Portfolio', icon: <FolderKanban className="h-4 w-4" /> },
      { to: '/requirements', label: 'Radar', hint: 'Scan & triage', icon: <RadarIcon className="h-4 w-4" /> },
      { to: '/project/requirements', label: 'Req list', hint: 'Per project', icon: <ClipboardList className="h-4 w-4" /> },
      { to: '/contextos', label: 'Contextos', hint: 'Snapshots', icon: <BookOpen className="h-4 w-4" /> },
    ],
  },
  {
    title: 'Learn',
    items: [
      { to: '/lessons', label: 'Lessons', hint: 'What worked', icon: <Lightbulb className="h-4 w-4" /> },
      { to: '/insights', label: 'Insights', hint: 'Patterns', icon: <Sparkles className="h-4 w-4" /> },
    ],
  },
  {
    title: 'Inventory',
    items: [
      { to: '/inventory', label: 'Stock', hint: 'Items on hand', icon: <Boxes className="h-4 w-4" /> },
      { to: '/inventory/restock', label: 'Restock', hint: 'Purchase queue', icon: <ShoppingCart className="h-4 w-4" /> },
      { to: '/inventory/logs', label: 'Change Logs', hint: 'Audit trail', icon: <History className="h-4 w-4" /> },
      { to: '/inventory/sets', label: 'Set Builder', hint: 'Bill of materials', icon: <Layers className="h-4 w-4" /> },
    ],
  },
  {
    title: 'WhatsApp',
    items: [
      { to: '/whatsapp', label: 'Connect', hint: 'Link a device', icon: <PlugZap className="h-4 w-4" /> },
      { to: '/whatsapp/official', label: 'Official API', hint: 'Meta Cloud API', icon: <ShieldAlert className="h-4 w-4" /> },
      { to: '/whatsapp/campaigns', label: 'Campaigns', hint: 'Bulk + targeted', icon: <Send className="h-4 w-4" /> },
      { to: '/whatsapp/audience', label: 'Audience', hint: 'Contacts & segments', icon: <Users className="h-4 w-4" /> },
      { to: '/whatsapp/templates', label: 'Templates', hint: 'Variables', icon: <FileText className="h-4 w-4" /> },
      { to: '/whatsapp/messages', label: 'Message Logs', hint: 'History', icon: <MessagesSquare className="h-4 w-4" /> },
      { to: '/whatsapp/followups', label: 'Follow-ups', hint: 'Waiting replies', icon: <MessageSquareReply className="h-4 w-4" /> },
    ],
  },
  {
    title: 'AI Assist',
    items: [
      { to: '/ai', label: 'Chats', hint: 'Draft messages', icon: <MessageSquare className="h-4 w-4" /> },
      { to: '/ai/providers', label: 'Gemini keys', hint: 'Free tier + rotation', icon: <KeyRound className="h-4 w-4" /> },
      { to: '/ai/web', label: 'Web Clients', hint: 'ChatGPT / Ollama', icon: <Globe className="h-4 w-4" /> },
    ],
  },
  {
    title: 'Automation',
    items: [
      { to: '/automation', label: 'Rules', hint: 'Auto-replies', icon: <Workflow className="h-4 w-4" /> },
      { to: '/automation/logs', label: 'Logs', hint: 'Processing trail', icon: <ScrollText className="h-4 w-4" /> },
      { to: '/automation/prompts', label: 'Operator queue', hint: 'Needs a decision', icon: <AlertTriangle className="h-4 w-4" /> },
    ],
  },
  {
    title: 'Help',
    items: [
      { to: '/guide', label: 'Setup Guide', hint: 'Connect everything', icon: <Compass className="h-4 w-4" /> },
      { to: '/settings', label: 'Settings', hint: 'Storage + terminal', icon: <Settings className="h-4 w-4" /> },
    ],
  },
];

const MOBILE_TABS: NavLinkDef[] = [
  { to: '/capture', label: 'MessMap', hint: '', icon: <Wand2 className="h-3.5 w-3.5" /> },
  { to: '/projects', label: 'Projects', hint: '', icon: <FolderKanban className="h-3.5 w-3.5" /> },
  { to: '/requirements', label: 'Radar', hint: '', icon: <RadarIcon className="h-3.5 w-3.5" /> },
  { to: '/inventory', label: 'Stock', hint: '', icon: <Boxes className="h-3.5 w-3.5" /> },
];

/* ------------------------------------------------------------------ */
/* Sidebar                                                             */
/* ------------------------------------------------------------------ */

const NavItem: React.FC<NavLinkDef> = ({ to, label, hint, icon }) => (
  <NavLink
    to={to}
    end={to === '/projects' || to === '/capture'}
    className={({ isActive }) => cn('nav-item', isActive ? 'nav-item-active' : 'nav-item-idle')}
  >
    {({ isActive }) => (
      <>
        {/* The vertical rail that used to run down the left edge is gone. It read as
            a line joining every icon together, which made the list look like a
            diagram rather than a menu. The active state is now carried by the icon
            chip's own background and border, which is unambiguous without drawing
            anything between the rows. */}
        <span
          className={cn(
            'flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border transition',
            isActive
              ? 'border-brand-200 bg-surface text-brand-700 shadow-sm'
              : 'border-transparent bg-night-800/70 text-ink-500',
          )}
        >
          {icon}
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate">{label}</p>
          {hint ? (
            <p className={cn('truncate text-[11px]', isActive ? 'text-brand-600' : 'text-ink-600')}>
              {hint}
            </p>
          ) : null}
        </div>
      </>
    )}
  </NavLink>
);

const Brand: React.FC = () => (
  <div className="relative overflow-hidden border-b border-white/10 px-5 py-4">
    <div
      aria-hidden
      className="pointer-events-none absolute -right-8 -top-10 h-24 w-24 rounded-full bg-brand-500/10 blur-2xl"
    />
    <NexGPTLogo size={36} />
  </div>
);

const Sidebar: React.FC = () => {
  const setCaptureOpen = useWorkOSStore((s) => s.setCaptureOpen);
  const openSearch = useWorkOSStore((s) => s.openSearch);

  return (
    <aside className="fixed inset-y-0 left-0 z-30 hidden w-72 shrink-0 flex-col border-r border-white/10 bg-[#0a0b0d]/85 backdrop-blur-xl md:flex">
      <Brand />

      <nav className="flex-1 space-y-5 overflow-y-auto p-3">
        {NAV.map((group) => (
          <div key={group.title}>
            <p className="px-3 pb-1.5 text-[10px] font-bold uppercase tracking-[0.08em] text-ink-600">
              {group.title}
            </p>
            <div className="space-y-0.5">
              {group.items.map((item) => (
                <NavItem key={item.to} {...item} />
              ))}
            </div>
          </div>
        ))}
      </nav>

      <div className="space-y-2 border-t border-white/10 p-3">
        <Button
          variant="secondary"
          className="w-full"
          size="sm"
          leftIcon={<Command className="h-3.5 w-3.5" />}
          onClick={openSearch}
        >
          Quick find
        </Button>
        <Button className="w-full" size="sm" onClick={() => setCaptureOpen(true)}>
          Quick capture
        </Button>
      </div>
    </aside>
  );
};

/* ------------------------------------------------------------------ */
/* Mobile header                                                       */
/* ------------------------------------------------------------------ */

const MobileHeader: React.FC = () => {
  const setCaptureOpen = useWorkOSStore((s) => s.setCaptureOpen);

  return (
    <header className="sticky top-0 z-20 border-b border-white/10 bg-[#0a0b0d]/85 backdrop-blur-md md:hidden">
      <div className="flex items-center justify-between px-4 py-3">
        <Link to="/capture" className="flex items-center gap-2">
          <NexGPTMark size={30} />
          <span className="font-display font-bold text-ink-900">NexGPT</span>
        </Link>
        <Button size="sm" onClick={() => setCaptureOpen(true)}>
          Capture
        </Button>
      </div>
      <div className="flex gap-1 overflow-x-auto px-4 pb-3">
        {MOBILE_TABS.map((t) => (
          <NavLink
            key={t.to}
            to={t.to}
            end={t.to === '/capture'}
            className={({ isActive }) =>
              cn(
                'inline-flex shrink-0 items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-medium transition',
                isActive
                  ? 'bg-brand-600 text-ink-50 shadow-soft'
                  : 'border border-white/10 bg-surface text-ink-600',
              )
            }
          >
            {t.icon}
            {t.label}
          </NavLink>
        ))}
      </div>
    </header>
  );
};

/* ------------------------------------------------------------------ */
/* Dashboard (the `/` landing route)                                   */
/* ------------------------------------------------------------------ */

const Dashboard: React.FC = () => {
  const { projects, tasks, blockers, findings, captures, lessons, insights, snapshots } =
    useWorkOSStore();
  const location = useLocation();
  const query = new URLSearchParams(location.search);
  const pid = query.get('projectId');

  const scoped = <T extends { projectId: string }>(list: T[]) =>
    pid ? list.filter((x) => x.projectId === pid) : list;

  const tasks_ = scoped(tasks);
  const blockers_ = scoped(blockers);
  const findings_ = scoped(findings);

  const done = tasks_.filter((t) => t.status === 'done').length;
  const openBlockers = blockers_.filter((b) => !b.resolved).length;
  const openFindings = findings_.filter((f) => !f.resolved).length;
  const setCaptureOpen = useWorkOSStore((s) => s.setCaptureOpen);

  return (
    <div className="mx-auto w-full max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      <header className="mb-8">
        <div className="inline-flex items-center gap-1.5 rounded-full border border-brand-100 bg-brand-50 px-3 py-1 text-xs font-semibold text-brand-700">
          <LayoutDashboard className="h-3.5 w-3.5" />
          Command centre
        </div>
        <h1 className="mt-3 text-3xl font-bold tracking-tight text-ink-900">
          Understand your work. Organize it. Finish it.{' '}
          <span className="gradient-text">Learn from it.</span>
        </h1>
        <p className="mt-2 max-w-2xl text-sm text-ink-500">
          Everything below is computed from the local store. Nothing leaves this machine unless you
          plug in an external AI provider.
        </p>
      </header>

      <section className="mb-8 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <StatCard label="Projects" value={pid ? 1 : projects.length} icon={<FolderKanban className="h-4 w-4" />} />
        <StatCard label="Tasks" value={tasks_.length} hint={`${done} done`} tone="info" icon={<CheckCircle2 className="h-4 w-4" />} />
        <StatCard label="Open blockers" value={openBlockers} tone={openBlockers ? 'danger' : 'success'} icon={<ShieldAlert className="h-4 w-4" />} />
        <StatCard label="Open findings" value={openFindings} tone={openFindings ? 'warning' : 'success'} icon={<RadarIcon className="h-4 w-4" />} />
        <StatCard label="Captures" value={captures.length} icon={<Wand2 className="h-4 w-4" />} />
        <StatCard label="Lessons" value={lessons.length + insights.length} icon={<Brain className="h-4 w-4" />} />
      </section>

      <DailyDigestPanel />

      <section className="grid gap-4 lg:grid-cols-2">
        <div className="card p-6">
          <h2 className="section-title">Projects</h2>
          <p className="mt-1 text-sm text-ink-500">Jump into a workspace.</p>
          {projects.length === 0 ? (
            <div className="mt-4 rounded-xl border border-dashed border-white/15 bg-white/[0.02] p-5">
              <p className="font-medium text-ink-900">Your workspace is ready for its first project.</p>
              <p className="mt-1 text-sm text-ink-500">Capture a brief, meeting note, or screenshot and turn it into trackable work.</p>
              <Button className="mt-4" size="sm" onClick={() => setCaptureOpen(true)}>Start with a capture</Button>
            </div>
          ) : <ul className="mt-4 space-y-2">
            {projects.map((p) => {
              const pct = tasks.filter((t) => t.projectId === p.id);
              const pctDone = pct.filter((t) => t.status === 'done').length;
              const progress = pct.length ? Math.round((pctDone / pct.length) * 100) : 0;
              return (
                <li key={p.id}>
                  <Link
                    to={`/projects/${p.id}`}
                    className="group flex items-center gap-4 rounded-xl border border-white/10 p-4 transition hover:border-brand-200 hover:bg-brand-50/40"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-semibold text-ink-900">{p.name}</p>
                      <p className="truncate text-xs text-ink-500">{p.description}</p>
                      <div className="mt-2 flex items-center gap-2">
                        <div className="h-1.5 w-32 overflow-hidden rounded-full bg-night-800">
                          <div
                            className="h-full rounded-full bg-brand-600 transition-[width] duration-500"
                            style={{ width: `${progress}%` }}
                          />
                        </div>
                        <span className="text-[11px] font-medium text-ink-500">
                          {pctDone}/{pct.length}
                        </span>
                      </div>
                    </div>
                    <ChevronRight className="h-4 w-4 shrink-0 text-ink-600 transition group-hover:translate-x-0.5 group-hover:text-brand-600" />
                  </Link>
                </li>
              );
            })}
          </ul>}
        </div>

        <div className="space-y-4">
          <div className="card p-6">
            <h2 className="section-title">Recent snapshots</h2>
            <p className="mt-1 text-sm text-ink-500">Restorable points in project history.</p>
            {snapshots.length === 0 ? (
              <div className="mt-4 rounded-xl border border-dashed border-white/15 p-4">
                <p className="text-sm text-ink-500">Snapshots give you a restore point before a major change.</p>
                <Link to="/contextos" className="mt-3 inline-flex text-sm font-semibold text-brand-500 hover:text-brand-400">Create your first snapshot <ChevronRight className="ml-1 h-4 w-4" /></Link>
              </div>
            ) : (
              <ul className="mt-4 space-y-2">
                {[...snapshots]
                  .sort((a, b) => b.capturedAt.localeCompare(a.capturedAt))
                  .slice(0, 4)
                  .map((s) => (
                    <li key={s.id} className="flex items-center gap-3 rounded-xl border border-white/10 p-3">
                      <BookOpen className="h-4 w-4 shrink-0 text-ink-600" />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium text-ink-900">{s.title}</p>
                        <p className="truncate text-xs text-ink-500">{s.summary}</p>
                      </div>
                      <Badge variant="muted" size="sm">
                        {projects.find((p) => p.id === s.projectId)?.name ?? 'Unknown'}
                      </Badge>
                    </li>
                  ))}
              </ul>
            )}
          </div>

          <div className="card p-6">
            <h2 className="section-title">Quick actions</h2>
            <div className="mt-4 grid grid-cols-2 gap-2">
              {[
                { to: '/capture', label: 'Extract from text' },
                { to: '/requirements', label: 'Run Radar scan' },
                { to: '/contextos', label: 'Take a snapshot' },
                { to: '/inventory', label: 'Check stock' },
              ].map((a) => (
                <Link
                  key={a.to}
                  to={a.to}
                  className={cn(
                    'inline-flex h-8 items-center justify-center rounded-lg px-3 text-[13px] font-medium transition',
                    'border border-white/10 bg-surface text-ink-800 shadow-soft hover:bg-surface-soft',
                  )}
                >
                  {a.label}
                </Link>
              ))}
            </div>
          </div>
        </div>
      </section>

      <BusinessOverviewPanel projectId={pid} />
      <WorkflowsPanel />
    </div>
  );
};

/* ------------------------------------------------------------------ */
/* Projects index                                                      */
/* ------------------------------------------------------------------ */

const ProjectsIndex: React.FC = () => {
  const projects = useWorkOSStore((s) => s.projects);
  const tasks = useWorkOSStore((s) => s.tasks);
  const blockers = useWorkOSStore((s) => s.blockers);
  const createProject = useWorkOSStore((s) => s.createProject);
  const setCurrent = useWorkOSStore((s) => s.setCurrent);
  const pushToast = useWorkOSStore((s) => s.pushToast);

  const [creating, setCreating] = React.useState(false);
  const [name, setName] = React.useState('');

  const submit = () => {
    const trimmed = name.trim();
    if (!trimmed) return;
    const p = createProject({ name: trimmed });
    setCurrent(p.id);
    pushToast({ kind: 'success', title: 'Project created', body: trimmed });
    setName('');
    setCreating(false);
  };

  const card = 'card p-6 transition hover:shadow-card';

  return (
    <div className="mx-auto w-full max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      <header className="mb-8 flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-1.5 rounded-full border border-brand-100 bg-brand-50 px-3 py-1 text-xs font-semibold text-brand-700">
            <FolderKanban className="h-3.5 w-3.5" />
            Portfolio
          </div>
          <h1 className="mt-3 text-3xl font-bold tracking-tight text-ink-900">Projects</h1>
          <p className="mt-1 text-sm text-ink-500">
            Each project owns its own tasks, requirements, captures, blockers, decisions and
            snapshots.
          </p>
        </div>
        {creating ? (
          <div className="flex w-full items-center gap-2 sm:w-auto">
            <input
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') submit();
                if (e.key === 'Escape') setCreating(false);
              }}
              placeholder="Project name"
              className="input max-w-xs"
            />
            <Button size="sm" onClick={submit} disabled={!name.trim()}>
              Create
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setCreating(false)}>
              Cancel
            </Button>
          </div>
        ) : (
          <Button onClick={() => setCreating(true)}>New project</Button>
        )}
      </header>

      {projects.length === 0 ? (
        <div className={card}>
          <p className="text-sm text-ink-500">
            No projects yet. Create one to start capturing work against it.
          </p>
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {projects.map((p) => {
            const pt = tasks.filter((t) => t.projectId === p.id);
            const done = pt.filter((t) => t.status === 'done').length;
            const progress = pt.length ? Math.round((done / pt.length) * 100) : 0;
            const open = blockers.filter((b) => b.projectId === p.id && !b.resolved).length;

            return (
              <Link key={p.id} to={`/projects/${p.id}`} className={cn(card, 'block')}>
                <div className="flex items-start justify-between gap-3">
                  <h2 className="min-w-0 truncate font-display text-lg font-bold text-ink-900">
                    {p.name}
                  </h2>
                  <Badge variant={p.status === 'done' ? 'success' : 'info'} size="sm">
                    {p.status}
                  </Badge>
                </div>
                <p className="mt-1.5 line-clamp-2 min-h-[2.5rem] text-sm text-ink-500">
                  {p.description ?? 'No description.'}
                </p>

                <div className="mt-4">
                  <div className="mb-1 flex items-center justify-between text-[11px] font-medium text-ink-500">
                    <span>
                      {done}/{pt.length} tasks
                    </span>
                    <span>{progress}%</span>
                  </div>
                  <div className="h-1.5 overflow-hidden rounded-full bg-night-800">
                    <div
                      className="h-full rounded-full bg-brand-600 transition-[width] duration-500"
                      style={{ width: `${progress}%` }}
                    />
                  </div>
                </div>

                <div className="mt-4 flex flex-wrap items-center gap-1.5">
                  {(p.tags ?? []).slice(0, 3).map((t) => (
                    <Badge key={t} variant="muted" size="sm">
                      {t}
                    </Badge>
                  ))}
                  {open > 0 ? (
                    <Badge variant="danger" size="sm">
                      {open} blocker{open === 1 ? '' : 's'}
                    </Badge>
                  ) : null}
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
};

/* ------------------------------------------------------------------ */
/* Shell                                                               */
/* ------------------------------------------------------------------ */

/**
 * Runs the Firestore sync hook.
 *
 * A separate component because `Shell` returns early for unauthenticated
 * sessions, and a hook cannot be called after a conditional return. Mounting
 * this child only once signed in keeps that ordering rule intact while
 * guaranteeing no sync logic exists for a signed-out session.
 */
const CloudSyncHost: React.FC = () => {
  useCloudSync();
  return null;
};

function Shell() {
  const { status, user, signOut } = useAuth();
  const uid = useUid();

  // Rehydrate + persist the textile/wholesaler slice (inventory, WhatsApp, AI,
  // automation) alongside the project slice the store handles internally.
  //
  // Called unconditionally, above the auth gate, so hook order is stable. The uid is
  // passed in and used as the effect's dependency: hydration must happen per account
  // and must not happen at all while signed out. Previously this ran once on first
  // paint with empty deps, which is before the account is known - so it read the
  // shared unscoped key and then persisted that state over the signed-in account's
  // real records on the first edit.
  useWholesalerPersistence(uid);

  // The project store initialises at MODULE IMPORT, which is strictly before any
  // account is known - so `initialStateFromPersisted()` resolved `scopedKey()` with no
  // uid and read the shared unscoped bucket. A second operator therefore started from
  // the first operator's projects, and the persistence subscriber then wrote that
  // over their real records on the first edit.
  //
  // Re-hydrate now that the account is known. `setStorageScope` is a module-level
  // write performed synchronously in the auth callback, so it has already happened by
  // the time this effect runs.
  React.useEffect(() => {
    if (!uid) return;
    useWorkOSStore.getState().hydrate();
  }, [uid]);

  // Terms & risk acceptance is a SECOND, independent gate. It intentionally sits
  // above every route and both stores: a signed-in operator who has not accepted
  // the current documents sees only this screen. The hook MUST be called before
  // the auth returns below — hooks cannot be conditional, and moving this after
  // an early return changes the hook count when the session resolves.
  const terms = useTermsAcceptance(uid);

  // Nothing behind the gate renders until the session is resolved. Returning
  // early also guarantees the routes below never mount, so a page cannot read
  // store state that has not been attributed to a signed-in account.
  if (status === 'loading') return <AuthBootScreen />;
  if (status !== 'signed-in') return <SignInScreen />;
  if (!uid || terms.checking || !terms.decision?.proceed) {
    return (
      <TermsGate
        uid={uid ?? ''}
        email={user?.email}
        state={terms}
        onSignOut={() => void signOut()}
      />
    );
  }

  return (
    <div className="min-h-screen bg-surface-soft">
      <CloudSyncHost />
      <Sidebar />
      {/* Matches the sidebar's own width. These two have to move together or the content
            pane slides under the sidebar. */}
        <div className="md:pl-72">
        <MobileHeader />
        <main>
          <Routes>
            <Route path="/" element={<Dashboard />} />

            {/* Capture & extract */}
            <Route path="/capture" element={<MessMapPage />} />
            <Route path="/snapflow" element={<SnapFlowPage />} />

            {/* Projects */}
            <Route path="/projects" element={<ProjectsIndex />} />
            <Route path="/projects/:project" element={<ProjectLayout />}>
              <Route index element={<ProjectOverviewTab />} />
              <Route path="requirements" element={<ProjectRequirementsTab />} />
              <Route path="tasks" element={<ProjectTasksTab />} />
              <Route path="captures" element={<ProjectCapturesTab />} />
              <Route path="context" element={<ProjectContextTab />} />
              <Route path="decisions" element={<ProjectDecisionsTab />} />
          <Route path="blockers" element={<ProjectBlockersTab />} />
          <Route path="timeline" element={<ProjectTimelineTab />} />
            </Route>
            <Route path="/contextos" element={<ContextosPage />} />

            {/* Learn */}
            <Route path="/lessons" element={<LessonsPage />} />
            <Route path="/insights" element={<InsightsPage />} />
            <Route path="/projects/:project/autopsy" element={<AutopsyPage />} />

            {/* Radar */}
            <Route path="/requirements" element={<RadarPage />} />
            <Route
              path="/project/requirements"
              element={
                <div className="mx-auto w-full max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
                  <RequirementsListPageContent />
                </div>
              }
            />

            {/* Inventory */}
            <Route path="/inventory" element={<InventoryPage />} />
            <Route path="/inventory/restock" element={<RestockPage />} />
            <Route path="/inventory/logs" element={<InventoryLogsPage />} />
            <Route path="/inventory/sets" element={<SetBuilderPage />} />

            {/* WhatsApp */}
            <Route path="/whatsapp" element={<WhatsAppConnectPage />} />
        <Route path="/whatsapp/official" element={<OfficialMessagingPage />} />
            <Route path="/whatsapp/campaigns" element={<CampaignsPage />} />
            <Route path="/whatsapp/audience" element={<AudiencePage />} />
            <Route path="/whatsapp/templates" element={<TemplatesPage />} />
            <Route path="/whatsapp/messages" element={<MessageLogsPage />} />
            <Route path="/whatsapp/followups" element={<FollowUpsPage />} />

            {/* AI */}
            <Route path="/ai" element={<AIChatsPage />} />
            <Route path="/ai/providers" element={<AIProvidersPage />} />
            <Route path="/ai/web" element={<AIWebClientsPage />} />

            {/* Automation */}
            <Route path="/automation" element={<AutomationRulesPage />} />
            <Route path="/automation/logs" element={<AutomationLogsPage />} />
            <Route path="/automation/prompts" element={<OutOfStockPromptsPage />} />

            <Route path="/guide" element={<GuidePage />} />
            <Route path="/settings" element={<SettingsPage />} />

            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </main>
      </div>

      <MessMapCaptureModal />
      <GeminiSidebar />
      <Overlays />
    </div>
  );
}

/**
 * The provider sits outside the shell so the gate can read it. Sign-in is the
 * precondition for everything below, including the redirect result that has to
 * be consumed once at startup.
 */
const App: React.FC = () => (
  <AuthProvider>
    <Shell />
  </AuthProvider>
);

export default App;
