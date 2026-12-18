/**
 * Mounts the two project tabs and proves they render real data.
 *
 * ## Why this exists
 *
 * The Blockers and Timeline tabs were previously verified only by `tsc -b` and by the
 * route table containing a matching path. Both are static checks: neither starts the
 * component, so neither would notice a crash on mount, a bad `useParams()` read, a
 * selector pointing at the wrong store slice, or a record silently filtered out.
 *
 * The reason they were never mounted was the sign-in gate — the routes sit behind auth, so
 * the app could not be clicked through. That is a reason the UI could not be exercised by
 * hand, not a reason the components cannot be rendered.
 *
 * This bypasses auth deliberately, and says so: it does not stub the auth module and does
 * not pretend to test it. It mounts exactly the components the router mounts, with real
 * records in the real store.
 *
 * ## The zustand server-render trap, which cost most of the effort here
 *
 * The first version seeded with `setState` and every record rendered as zero. Isolating it
 * against a bare three-line zustand store gave:
 *
 *     trivial.setState({ n: 42 });   renderToStaticMarkup(<Probe/>)
 *     -> sel=0   getState=42
 *
 * zustand 4.5.7 passes `getInitialState()` as React's `useSyncExternalStore`
 * `getServerState`. During server rendering React uses that argument and ignores
 * `getState()`, so a component reads the state the store was *created* with and every
 * `setState` since is invisible. This is library behaviour, not an app bug.
 *
 * The fix is to seed `localStorage` before the store module is ever imported, so the store
 * initialises from the data. That is also the path the real app takes on boot, so the test
 * exercises hydration rather than bypassing it.
 *
 * Each scenario runs in its own child process because the store is a module-level
 * singleton: one process cannot hold two different initial states.
 *
 * ## What this does and does not prove
 *
 * Proves: both tabs mount; `:project` reaches them; they read the right store slice; real
 * records appear, correctly ordered and correctly scoped to one project; an empty project
 * shows an empty state rather than a crash.
 *
 * Does not prove: anything about the auth gate, Firestore, or the Electron shell. Those
 * need a real account and a real browser, and claiming otherwise would be worse than
 * saying so.
 *
 * Run: node scripts/test-tab-render.mjs
 */
import { build } from 'esbuild';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

let pass = 0;
let fail = 0;
function ok(name, cond, detail) {
  if (cond) {
    pass++;
    console.log('  ok    ' + name);
  } else {
    fail++;
    console.log('  FAIL  ' + name + (detail ? ' — ' + detail : ''));
  }
}

const root = process.cwd();
// Inside the project, not the system temp dir: react and zustand are marked external so
// the test drives the real installed copies, and a bundle outside the project cannot
// resolve this project's node_modules.
const outDir = mkdtempSync(path.join(root, 'node_modules', '.nexgpt-tabrender-'));

const NOW = '2026-01-15T10:00:00.000Z';

/* -------------------------------------------------------------------------- */
/* the scenario runner                                                         */
/* -------------------------------------------------------------------------- */

const runner = `
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

const NOW = '2026-01-15T10:00:00.000Z';
const scenario = process.env.NEXGPT_SCENARIO;

const SEED_BLOCKERS = [
  { id: 'b1', projectId: 'p1', title: 'Waiting on the mill', description: 'No reply from supplier',
    severity: 'critical', resolved: false, createdAt: NOW },
  { id: 'b2', projectId: 'p1', title: 'Lab dip pending', severity: 'medium', resolved: false,
    createdAt: '2026-01-14T09:00:00.000Z' },
  { id: 'b3', projectId: 'p1', title: 'Earlier resolved thing', severity: 'low', resolved: true,
    createdAt: '2026-01-01T09:00:00.000Z', resolvedAt: '2026-01-02T09:00:00.000Z' },
  // Another project's blocker: must never appear on this project's tab.
  { id: 'bX', projectId: 'other-project', title: 'NOT MINE', severity: 'high',
    resolved: false, createdAt: NOW },
];

const SEED_EVENTS = [
  { id: 'e1', projectId: 'p1', kind: 'blocker', title: 'Blocker raised', occurredAt: NOW },
  { id: 'e2', projectId: 'p1', kind: 'decision', title: 'Chose supplier A',
    occurredAt: '2026-01-14T12:00:00.000Z' },
  { id: 'eX', projectId: 'other-project', kind: 'task', title: 'NOT MINE EITHER',
    occurredAt: NOW },
];

/** Installs window + localStorage carrying the seed, before the store is imported. */
function installStorage(state) {
  const payload = {
    version: 1,
    savedAt: NOW,
    projects: [{ id: 'p1', name: 'Demo', createdAt: NOW }],
    currentProjectId: 'p1',
    captures: [], tasks: [], requirements: [], findings: [], screenshots: [],
    blockers: state.blockers,
    decisions: [], snapshots: [], lessons: [], insights: [],
    timelineEvents: state.events,
    deadlines: [], dependencies: [], notes: [], autopsies: [],
    settings: {}, toasts: [], ui: {},
  };
  const store = new Map([['workos::v1', JSON.stringify(payload)]]);
  const ls = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => void store.set(k, String(v)),
    removeItem: (k) => void store.delete(k),
    clear: () => void store.clear(),
    key: (i) => [...store.keys()][i] ?? null,
    get length() { return store.size; },
  };
  globalThis.localStorage = ls;
  globalThis.window = globalThis.window || globalThis;
  globalThis.window.localStorage = ls;
}

const SEEDS = {
  seeded: { blockers: SEED_BLOCKERS, events: SEED_EVENTS },
  empty: { blockers: [], events: [] },
};

installStorage(SEEDS[scenario] || SEEDS.seeded);
globalThis.NEXGPT_TEST_PROJECT = scenario === 'noproject' ? undefined : 'p1';

// An async IIFE rather than top-level await: the bundle is CommonJS, which does not
// support it. The dynamic imports have to happen here, after installStorage, so the store
// initialises from the seed.
const SCENARIOS = {
  blockers: async () => React.createElement(
    (await import('@/modules/projects/tabs/ProjectBlockersTab')).ProjectBlockersTab),
  timeline: async () => React.createElement(
    (await import('@/modules/projects/tabs/ProjectTimelineTab')).ProjectTimelineTab),
  overview: async () => {
    const { BusinessOverviewPanel } = await import('@/modules/business/BusinessOverviewPanel');
    return React.createElement(BusinessOverviewPanel, { projectId: 'p1' });
  },
  workflows: async () => React.createElement(
    (await import('@/modules/business/WorkflowsPanel')).WorkflowsPanel),
  terms: async () => {
    const { TermsGate } = await import('@/modules/compliance/TermsGate');
    const { checkAcceptance } = await import('@/modules/compliance/terms');
    const state = {
      decision: checkAcceptance(null), checking: false,
      accept: () => true, revoke: () => {},
    };
    return React.createElement(TermsGate, {
      uid: 'u1', email: 'operator@example.com', state, onSignOut: () => {},
    });
  },
  official: async () => React.createElement(
    (await import('@/modules/whatsapp/pages/OfficialMessagingPage')).OfficialMessagingPage),
  inventory: async () => React.createElement(
    (await import('@/modules/inventory/pages/InventoryPage')).InventoryPage),
  restock: async () => React.createElement(
    (await import('@/modules/inventory/pages/RestockPage')).RestockPage),
  inventoryLogs: async () => React.createElement(
    (await import('@/modules/inventory/pages/InventoryLogsPage')).InventoryLogsPage),
  followups: async () => React.createElement(
    (await import('@/modules/whatsapp/pages/FollowUpsPage')).FollowUpsPage),
  digest: async () => React.createElement(
    (await import('@/modules/business/DailyDigestPanel')).DailyDigestPanel),
  automation: async () => React.createElement(
    (await import('@/modules/automation/pages/AutomationRulesPage')).AutomationRulesPage),
  automationLogs: async () => React.createElement(
    (await import('@/modules/automation/pages/AutomationLogsPage')).AutomationLogsPage),
  operatorQueue: async () => React.createElement(
    (await import('@/modules/automation/pages/OutOfStockPromptsPage')).OutOfStockPromptsPage),
};

(async () => {
  const make = SCENARIOS[scenario] || SCENARIOS.blockers;
  const html = renderToStaticMarkup(await make());

  /*
   * The comparator is exercised directly.
   *
   * The default view filters resolved blockers out *before* sorting, so the "open before
   * resolved" branch never runs in a normal render. Proving the ordering through rendered
   * HTML alone passes even when that line is inverted — which it did, when the branch was
   * deliberately broken while developing this test. The cases the UI cannot reach are
   * asserted here instead.
   */
  const { byUrgency } = await import('@/modules/projects/tabs/ProjectBlockersTab');
  const mk = (over) => ({
    id: 'x', projectId: 'p1', title: 't', severity: 'medium', resolved: false,
    createdAt: '2026-01-01T00:00:00.000Z', ...over,
  });
  const ordering = {
    openBeforeResolved: byUrgency(mk({ resolved: false }), mk({ resolved: true })) < 0,
    resolvedAfterOpen: byUrgency(mk({ resolved: true }), mk({ resolved: false })) > 0,
    criticalBeforeLow: byUrgency(mk({ severity: 'critical' }), mk({ severity: 'low' })) < 0,
    lowAfterCritical: byUrgency(mk({ severity: 'low' }), mk({ severity: 'critical' })) > 0,
    newestFirst: byUrgency(
      mk({ createdAt: '2026-02-01T00:00:00.000Z' }),
      mk({ createdAt: '2026-01-01T00:00:00.000Z' }),
    ) < 0,
  };

  process.stdout.write('@@HTML@@' + html + '@@ORDERING@@' + JSON.stringify(ordering));
})();
`;

/**
 * Stub for `react-router-dom`.
 *
 * The tabs' entire render tree uses exactly one thing from it: `useParams`. Driving the
 * real router needed two copies of react-router to coexist — node resolves it to the UMD
 * dev build while the bundle sees the CJS one — which gave two `Route` identities and
 * "[Route] is not a <Route> component", an error about the harness rather than the app.
 *
 * So the router is replaced and the tab is not. The router's own wiring is asserted
 * separately by test-project-tabs.mjs, which reads App.tsx and ProjectLayout.tsx directly.
 */
const routerStub = `
export function useParams() {
  return { project: globalThis.NEXGPT_TEST_PROJECT };
}
export function useNavigate() { return () => {}; }
export const MemoryRouter = ({ children }) => children;
export const Routes = ({ children }) => children;
export const Route = () => null;
export const Link = ({ children }) => children;
export const NavLink = ({ children }) => children;
export const Navigate = () => null;
export const Outlet = () => null;
export function useLocation() { return { pathname: '/', search: '', hash: '' }; }
export function useSearchParams() { return [new URLSearchParams(), () => {}]; }
`;

const entry = path.join(outDir, 'entry.tsx');
writeFileSync(entry, runner, 'utf8');
const stubFile = path.join(outDir, 'router-stub.ts');
writeFileSync(stubFile, routerStub, 'utf8');
const bundle = path.join(outDir, 'bundle.cjs');

console.log('=== bundling the render harness ===');
await build({
  entryPoints: [entry],
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node18',
  outfile: bundle,
  jsx: 'automatic',
  logLevel: 'error',
  alias: {
    // tsconfig paths, mirrored because esbuild does not read tsconfig paths.
    '@': path.join(root, 'src'),
    'react-router-dom': stubFile,
  },
  define: {
    // Firebase config is never used by these tabs; a stub keeps the import graph intact.
    'import.meta.env.VITE_FIREBASE_API_KEY': JSON.stringify('AIzaSyRenderOnlyStub00000000'),
    'import.meta.env.VITE_FIREBASE_AUTH_DOMAIN': JSON.stringify('stub.firebaseapp.com'),
    'import.meta.env.VITE_FIREBASE_PROJECT_ID': JSON.stringify('nexgpt-stub'),
    'import.meta.env.VITE_FIREBASE_STORAGE_BUCKET': JSON.stringify('stub.appspot.com'),
    'import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID': JSON.stringify('123456789012'),
    'import.meta.env.VITE_FIREBASE_APP_ID': JSON.stringify('1:123:web:stub'),
    'import.meta.env.VITE_FIREBASE_DATABASE_URL': JSON.stringify('https://stub.firebaseio.com'),
    'import.meta.env.MODE': JSON.stringify('test'),
    'process.env.NODE_ENV': JSON.stringify('production'),
  },
  // react and react-dom stay external so renderToStaticMarkup and the components share
  // one React instance. react-router-dom is deliberately NOT external — see the stub.
  external: ['react', 'react-dom', 'react/jsx-runtime', 'zustand', 'date-fns', 'lucide-react', 'firebase'],
});

/* -------------------------------------------------------------------------- */

function run(scenario) {
  const r = spawnSync(process.execPath, [bundle], {
    env: { ...process.env, NEXGPT_SCENARIO: scenario },
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  if (r.status !== 0) {
    const err = ((r.stderr || '') + (r.stdout || ''))
      .split('\n')
      .filter((l) => l && !/useLayoutEffect|reactjs\.org|renderer's output|^\s*at /.test(l))
      .slice(0, 4)
      .join(' | ');
    return { ok: false, error: err || 'exited ' + r.status };
  }
  const out = r.stdout || '';
  const at = out.indexOf('@@HTML@@');
  if (at === -1) return { ok: false, error: 'no marker in output' };
  const ordAt = out.indexOf('@@ORDERING@@');
  let ordering = null;
  if (ordAt !== -1) {
    try {
      ordering = JSON.parse(out.slice(ordAt + 12).trim());
    } catch {
      ordering = null;
    }
  }
  return { ok: true, html: out.slice(at + 8, ordAt === -1 ? undefined : ordAt), ordering };
}

const blockers = run('blockers');
const timeline = run('timeline');
const empty = run('empty');
const noproject = run('noproject');

console.log('\n=== both tabs mount without throwing ===');
ok('blockers mounted', blockers.ok, blockers.error || '');
ok('timeline mounted', timeline.ok, timeline.error || '');
ok('blockers mounts with no data', empty.ok, empty.error || '');
ok('blockers survives an absent :project', noproject.ok, noproject.error || '');

console.log('\n=== blockers renders real records ===');
if (blockers.ok) {
  const h = blockers.html;
  ok('the critical blocker appears', h.includes('Waiting on the mill'));
  ok('the medium blocker appears', h.includes('Lab dip pending'));
  ok('its description is rendered', h.includes('No reply from supplier'));
  ok('the resolved blocker is hidden by default', !h.includes('Earlier resolved thing'));
  ok(
    'critical sorts above medium',
    h.indexOf('Waiting on the mill') < h.indexOf('Lab dip pending'),
    'a blocker you are stuck on should be first',
  );
  ok("another project's blocker is NOT rendered", !h.includes('NOT MINE'));
  ok('the raise form is present', h.includes('Raise a blocker'));
}

console.log('\n=== timeline renders real records ===');
if (timeline.ok) {
  const h = timeline.html;
  ok('the blocker event appears', h.includes('Blocker raised'));
  ok('the decision event appears', h.includes('Chose supplier A'));
  ok("another project's event is NOT rendered", !h.includes('NOT MINE EITHER'));
  ok('the filter controls are present', h.includes('blocker') && h.includes('decision'));
}

console.log('\n=== the empty state is a real empty state, not a crash ===');
if (empty.ok) {
  const h = empty.html;
  ok('it says nothing is blocked', /Nothing is blocked/i.test(h), h.slice(0, 140));
  ok('the raise form is still offered', h.includes('Raise a blocker'));
}

console.log('\n=== an absent :project shows nothing rather than another project ===');
if (noproject.ok) {
  const h = noproject.html;
  ok("it does not leak another project's records", !h.includes('NOT MINE'));
  ok('and it does not claim to be an error', !/error|undefined|NaN/i.test(h.replace(/<[^>]+>/g, ' ')));
}

console.log('\n=== every new panel mounts, not just compiles ===');
{
  const overview = run('overview');
  ok('business overview mounts', overview.ok, overview.error || '');
  ok('it renders the inventory section', String(overview.html || '').includes('Inventory alerts'));
  ok('it admits there is no sales source', /No sales data source connected/.test(String(overview.html || '')));

  const workflows = run('workflows');
  ok('workflows panel mounts', workflows.ok, workflows.error || '');
  ok('it renders its heading', /Workflows/.test(String(workflows.html || '')));
  {
    const h = String(workflows.html || '');
    const at = h.indexOf('Create run');
    const tag = at === -1 ? '' : h.slice(h.lastIndexOf('<button', at), at);
    ok('create is disabled until a workflow is chosen', /disabled/.test(tag), tag.slice(0, 120));
  }

  const terms = run('terms');
  ok('terms gate mounts', terms.ok, terms.error || '');
  ok('it shows all four required documents', (String(terms.html || '').match(/I have read and accept/g) || []).length === 4,
     String((String(terms.html || '').match(/I have read and accept/g) || []).length));
  ok('it offers no skip', !/skip|dismiss|remind me later/i.test(String(terms.html || '')));

  const official = run('official');
  ok('official messaging page mounts', official.ok, official.error || '');
  ok('it names the legacy bridge as deprecated', /legacy/i.test(String(official.html || '')));

  const inventory = run('inventory');
  ok('inventory page mounts', inventory.ok, inventory.error || '');
  ok('it offers a real add-item control', /Add item/.test(String(inventory.html || '')));
  ok('it shows the stock table', /Stock items/.test(String(inventory.html || '')));

  const restock = run('restock');
  ok('restock page mounts', restock.ok, restock.error || '');
  ok('it shows the queue summary', /To order/.test(String(restock.html || '')));
  ok('an empty queue is an honest empty state', /Nothing queued/.test(String(restock.html || '')));
  ok('the forecast says when it has nothing to project from',
     /No movement to project from yet/.test(String(restock.html || '')));

  const inventoryLogs = run('inventoryLogs');
  ok('change history mounts', inventoryLogs.ok, inventoryLogs.error || '');
  ok('it offers filters', /All actions/.test(String(inventoryLogs.html || '')) &&
     /All sources/.test(String(inventoryLogs.html || '')));
  ok('an empty log is an honest empty state',
     /No stock changes recorded yet/.test(String(inventoryLogs.html || '')));

  const followups = run('followups');
  ok('follow-ups page mounts', followups.ok, followups.error || '');
  {
    const h = String(followups.html || '');
    // The render harness cannot hydrate the wholesaler store (zustand's SSR
    // snapshot), so this proves the page mounts and tells the truth when empty.
    // Queue ranking and drafts are covered by test-followup.mjs.
    ok('an empty queue is an honest empty state', h.includes('No customer is waiting.'), h.slice(0, 120));
    ok('the reply target is adjustable', h.includes('Reply target'));
    ok('search and the overdue filter are present', h.includes('Overdue only') && h.includes('Search follow-ups'));
    ok('the bridge inbox control is present', h.includes('Bridge inbox'));
  }

  const digest = run('digest');
  ok('daily digest mounts', digest.ok, digest.error || '');
  {
    const h = String(digest.html || '');
    ok('it renders the digest heading', /Daily digest/.test(h));
    ok('it names what needs attention', /need attention|Nothing needs attention/.test(h));
    ok('every export control is real', h.includes('Download .md') && h.includes('Save to disk') && h.includes('Copy'));
    ok('it states that estimates are labelled', /Estimates are labelled/.test(h));
  }

  const automation = run('automation');
  ok('automation rules page mounts', automation.ok, automation.error || '');
  ok('it shows the real engine panel', /WhatsApp auto-reply engine/.test(String(automation.html || '')));
  ok('it keeps the local tester', /Test a message/.test(String(automation.html || '')));

  const automationLogs = run('automationLogs');
  ok('engine log page mounts', automationLogs.ok, automationLogs.error || '');
  ok('it reads the engine log, not a seeded array', /Processing Logs/.test(String(automationLogs.html || '')) && /Nothing logged yet/.test(String(automationLogs.html || '')));

  const operatorQueue = run('operatorQueue');
  ok('operator queue mounts', operatorQueue.ok, operatorQueue.error || '');
  ok('it shows no fake prompt rows', !/Lehenga sets available/.test(String(operatorQueue.html || '')));
  ok('its empty state explains where prompts come from', /engine creates a prompt/i.test(String(operatorQueue.html || '')));
}

console.log('\n=== the urgency comparator, including the branch the UI cannot reach ===');
if (blockers.ok && blockers.ordering) {
  const o = blockers.ordering;
  ok('an open blocker sorts before a resolved one', o.openBeforeResolved === true);
  ok('a resolved blocker sorts after an open one', o.resolvedAfterOpen === true);
  ok('critical sorts before low', o.criticalBeforeLow === true);
  ok('low sorts after critical', o.lowAfterCritical === true);
  ok('the newer of two equal blockers sorts first', o.newestFirst === true);
} else {
  ok('the comparator was exercised', false, 'no ordering data returned');
}

rmSync(outDir, { recursive: true, force: true });

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);