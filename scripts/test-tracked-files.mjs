/**
 * Add a check that the committed tree is self-sufficient.
 *
 * Run: node scripts/test-tracked-files.mjs
 *
 * ## Why this exists
 *
 * Two `.gitignore` patterns were unanchored — `data/` and `auth/` — so they
 * excluded `src/shared/data/` and `src/modules/auth/` at any depth. Four source
 * files existed on disk and were never committed: `demoProjects.ts` (imported by
 * the store, re-exported from the barrel) and the whole sign-in module.
 *
 * Every local check passed. Typecheck, 227 assertions, the build, the env guard —
 * all read the files that are on disk. `git add -A` reported nothing unusual,
 * because an ignored file is not an error and `git status` is clean by definition
 * for an ignored path. CI did a fresh checkout and reported five "Cannot find
 * module" errors.
 *
 * So: no gate in this repository could catch a file that exists locally and is
 * absent from git. This closes that gap.
 *
 * ## What it checks
 *
 * Two independent things, because either alone is insufficient:
 *
 * 1. Every path the source imports actually resolves. Catches a missing file
 *    whether or not it is ignored — a deleted file, a typo, a bad case on a
 *    case-insensitive filesystem.
 *
 * 2. No source directory is matched by `.gitignore`. Catches the cause rather
 *    than the symptom, and would have fired before the four files were needed.
 *
 * A third check reports anything ignored under `src/`, which is where a
 * mis-anchored pattern does its damage.
 */
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join, dirname, resolve, relative, extname } from 'node:path';
import { execFileSync } from 'node:child_process';

const ROOT = process.cwd();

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

/** All .ts/.tsx under a directory, skipping build output and dependencies. */
function walk(dir, out = []) {
  for (const entry of readdirSync(dir)) {
    if (entry === 'node_modules' || entry === 'dist' || entry === '.git') continue;
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) walk(full, out);
    else if (['.ts', '.tsx'].includes(extname(entry))) out.push(full);
  }
  return out;
}

function ignored(path) {
  try {
    execFileSync('git', ['check-ignore', '-q', path], { stdio: 'pipe' });
    return true;
  } catch {
    return false;
  }
}

/** Which ignore rule matched, for a diagnosis rather than a bare yes/no. */
function ignoredBy(path) {
  try {
    return execFileSync('git', ['check-ignore', '-v', path], { stdio: 'pipe', encoding: 'utf8' }).trim();
  } catch {
    return null;
  }
}

/* -------------------------------------------------------------------------- */
console.log('\n=== every relative import resolves ===');

{
  const files = walk(join(ROOT, 'src'));
  const missing = [];
  // `import ... from '...'` and bare `export ... from '...'`.
  const IMPORT_RE = /(?:^|\n)\s*(?:import|export)[\s\S]{0,400}?from\s+['"](\.[^'"]+)['"]/g;

  for (const file of files) {
    const text = readFileSync(file, 'utf8');
    for (const m of text.matchAll(IMPORT_RE)) {
      const spec = m[1];
      const base = resolve(dirname(file), spec);
      const candidates = [
        base,
        base + '.ts',
        base + '.tsx',
        base + '.d.ts',
        join(base, 'index.ts'),
        join(base, 'index.tsx'),
      ];
      if (!candidates.some((c) => existsSync(c))) {
        missing.push(`${relative(ROOT, file)} -> ${spec}`);
      }
    }
  }

  ok(
    `${files.length} source files, all relative imports resolve`,
    missing.length === 0,
    missing.slice(0, 8).join(' | '),
  );
}

/* -------------------------------------------------------------------------- */
console.log('\n=== no source file is ignored by .gitignore ===');

{
  const files = walk(join(ROOT, 'src'));
  const bad = files.filter((f) => ignored(relative(ROOT, f)));

  ok(
    `all ${files.length} source files are trackable`,
    bad.length === 0,
    bad.slice(0, 5).map((f) => `${relative(ROOT, f)} <- ${ignoredBy(relative(ROOT, f))}`).join(' | '),
  );
}

console.log('\n=== no source directory is ignored ===');
{
  const dirs = [];
  (function collect(dir) {
    for (const entry of readdirSync(dir)) {
      if (entry === 'node_modules' || entry === 'dist' || entry === '.git') continue;
      const full = join(dir, entry);
      if (statSync(full).isDirectory()) {
        dirs.push(full);
        collect(full);
      }
    }
  })(join(ROOT, 'src'));

  const bad = dirs.filter((d) => ignored(relative(ROOT, d)));
  ok(
    `all ${dirs.length} directories under src/ are trackable`,
    bad.length === 0,
    bad.map((d) => `${relative(ROOT, d)} <- ${ignoredBy(relative(ROOT, d))}`).join(' | '),
  );

  // Deliberately NOT asserted: that no directory under src/ is named `data`,
  // `auth`, `build` or similar.
  //
  // An earlier version of this file did assert that, and it failed on
  // `src/shared/data` and `src/modules/auth` — both legitimate names, both
  // perfectly good source directories. Forbidding them would only pressure
  // someone into renaming directories to satisfy a lint rule, and the rename
  // would break the imports it was meant to protect.
  //
  // The invariant that matters is the one above: whatever the directory is
  // called, nothing under src/ may be ignored.
}

/* -------------------------------------------------------------------------- */
console.log('\n=== .gitignore keeps the sensitive paths out ===');

{
  const mustIgnore = [
    '.env',
    '.env.local',
    'data/anything.json',
    'dist/index.html',
    'release/out/app.exe',
    'build/icon.png',
    'node_modules/x',
    'sidecar/.auth/session.json',
    'auth/session.json',
  ];
  const leaked = mustIgnore.filter((p) => !ignored(p));
  ok(
    `${mustIgnore.length} sensitive paths stay ignored`,
    leaked.length === 0,
    leaked.join(', '),
  );
}

console.log('\n=== the two patterns that caused this are anchored ===');
{
  const gi = readFileSync(join(ROOT, '.gitignore'), 'utf8').replace(/\r\n/g, '\n');
  const lines = gi.split('\n');
  const bareData = lines.findIndex((l) => l.trim() === 'data/');
  const bareAuth = lines.findIndex((l) => l.trim() === 'auth/');

  ok('no unanchored `data/` rule', bareData === -1, bareData !== -1 ? `line ${bareData + 1}` : '');
  ok('no unanchored `auth/` rule', bareAuth === -1, bareAuth !== -1 ? `line ${bareAuth + 1}` : '');
  ok('the anchored `/data/` is present', lines.some((l) => l.trim() === '/data/'));
  ok('the anchored `/auth/` is present', lines.some((l) => l.trim() === '/auth/'));
}

console.log('\n' + pass + ' passed, ' + fail + ' failed');
if (fail > 0) {
  console.log('\n  These checks exist because four source files were present on disk');
  console.log('  and absent from git, which no local gate could detect. A file that is');
  console.log('  ignored is not an error, and `git status` is clean for one by');
  console.log('  definition - so CI was the only place this could surface.');
}
process.exit(fail ? 1 : 0);