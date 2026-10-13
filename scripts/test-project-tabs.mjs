/**
 * Every project tab in the nav must actually route somewhere.
 *
 * ## The bug this exists to prevent
 *
 * `ProjectLayout` has listed "Blockers" and "Timeline" in its nav since the beginning,
 * but `App.tsx` registered no route for either. React Router found no match, fell through
 * to the project index, and the page silently re-rendered Overview. The user clicked a tab
 * and nothing happened, with no error anywhere — the worst failure mode a UI can have,
 * because it looks like the app is working.
 *
 * That mismatch is invisible to a type checker. `ProjectLayout` builds nav items as plain
 * data (`{ to: 'blockers', label: 'Blockers' }`), so the path is just a string and
 * nothing connects it to the route table. Only a test that reads both files can catch it.
 *
 * Run: node scripts/test-project-tabs.mjs
 */
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';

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

const read = (p) => readFileSync(path.join(process.cwd(), p), 'utf8');

const app = read('src/App.tsx');
const layout = read('src/modules/projects/ProjectLayout.tsx');

/* -------------------------------------------------------------------------- */
/* nav entries                                                                 */
/* -------------------------------------------------------------------------- */

const nav = [...layout.matchAll(/to:\s*'([^']*)'[^}]*label:\s*'([^']*)'/g)].map((m) => ({
  to: m[1],
  label: m[2],
}));

console.log(`\n=== ${nav.length} nav tabs found in ProjectLayout ===`);
for (const t of nav) console.log(`         ${t.to || '(index)'}  ->  ${t.label}`);

/* -------------------------------------------------------------------------- */
/* routes                                                                       */
/* -------------------------------------------------------------------------- */

// Both the nested children of `/projects/:project` and any absolute
// `/projects/:project/<x>` route count as "this tab is routable".
const routePaths = [...app.matchAll(/<Route\s+path="([^"]*)"/g)].map((m) => m[1]);
const hasIndex = /<Route\s+index\s+element=/.test(app);

function isRoutable(to) {
  if (to === '') return hasIndex;
  return routePaths.includes(to) || routePaths.includes('/projects/:project/' + to);
}

console.log('\n=== every nav tab resolves to a registered route ===');

ok('nav entries were found (parser is working)', nav.length > 0, 'the regex matched nothing');

for (const t of nav) {
  ok(
    `"${t.label}" routes to /projects/:project/${t.to || ''}`,
    isRoutable(t.to),
    'no matching <Route> in App.tsx — clicking this tab falls through to the index',
  );
}

console.log('\n=== every project child route has a component file ===');

// Each nested tab route should be backed by a real file, otherwise the route renders
// nothing even though the path matches. The catch-all `*` is excluded: it is a fallback,
// not a child tab, and it has no component of its own.
const childRoutes = routePaths.filter((p) => !p.startsWith('/') && p !== '' && !p.startsWith('*'));
const tabsDir = 'src/modules/projects/tabs';
const tabFiles = existsSync(tabsDir) ? readdirSafe(tabsDir) : [];

function readdirSafe(dir) {
  try {
    return readFileSync && require('node:fs').readdirSync(path.join(process.cwd(), dir));
  } catch {
    return [];
  }
}

for (const r of childRoutes) {
  const component = new RegExp(`<Route\\s+path="${r}"\\s+element=\\{<([A-Za-z0-9_]+)`).exec(app);
  const name = component ? component[1] : null;
  if (!name) {
    ok(`route "${r}" declares a component`, false, 'could not parse the element from App.tsx');
    continue;
  }
  const imported = app.includes(`import { ${name} }`);
  ok(`route "${r}" component ${name} is imported`, imported, 'referenced but never imported');
  if (tabFiles.length) {
    ok(`route "${r}" has a tab file`, tabFiles.some((f) => f.startsWith(name)), `no ${name}.tsx in tabs/`);
  }
}

console.log('\n=== the two tabs that had no route are now real pages ===');

for (const name of ['ProjectBlockersTab', 'ProjectTimelineTab']) {
  const file = `${tabsDir}/${name}.tsx`;
  ok(`${name}.tsx exists`, existsSync(path.join(process.cwd(), file)));
  ok(`${name} is imported by App.tsx`, app.includes(name));
  ok(`${name} is exported as a component`, /export function Project(Blockers|Timeline)Tab/.test(read(file)));
}

/* -------------------------------------------------------------------------- */
/* The test must be able to fail.                                             */
/*                                                                            */
/* A check that cannot fail is worse than no check: it reports green forever   */
/* while the bug is live. `test-ci-local.mjs` has broken three times this way. */
/* -------------------------------------------------------------------------- */

console.log('\n=== proof this test can fail ===');
{
  // Feed the same comparison a nav entry with no route, exactly as it was before the fix.
  const bogus = { to: 'does-not-exist', label: 'Does not exist' };
  const detected = !isRoutable(bogus.to);
  ok(
    'a tab with no registered route IS reported as a failure',
    detected,
    'the isRoutable() comparison is inverted or always true',
  );

  // And confirm the real comparison still accepts a genuine route.
  ok('"decisions" is accepted by the same comparison', isRoutable('decisions'));
}

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);