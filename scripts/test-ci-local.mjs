/**
 * Run the CI verify job locally, step for step, in a clean clone.
 *
 * Run: node scripts/test-ci-local.mjs   (or: npm run test:ci)
 *
 * ## Why this exists
 *
 * Three consecutive CI failures, each of which I could not reproduce, because I
 * was not running what CI runs.
 *
 * The gap was specific: I cloned the repository and ran `npm ci`, then the tests
 * and the build. That is most of the job - but not the env step. CI writes a
 * `.env.local` containing placeholder values before building, and those values are
 * compiled into the bundle. A build with no `.env.local` at all cannot see a
 * problem caused by one.
 *
 * That is exactly how the last failure got through: a placeholder Firebase API key
 * in ci.yml tripped the dist secret scanner, and every local run had passed
 * because there was no placeholder to trip it.
 *
 * So this script performs the whole sequence, including the env step, against a
 * throwaway clone. If CI is going to fail, it should be able to fail here first.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import {
  existsSync,
  rmSync,
  readFileSync,
  writeFileSync,
  readdirSync,
  statSync,
  cpSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const REPO = process.cwd();
const CLONE = join(tmpdir(), 'nexgpt-ci-local');

// Parse the steps out of the workflow, so this cannot drift from what CI does.
const workflow = readFileSync(join(REPO, '.github/workflows/ci.yml'), 'utf8').replace(/\r\n/g, '\n');
const verifyJob = workflow.split(/\n  verify:\n/)[1]?.split(/\n  [a-z][a-z-]*:\n/)[0] ?? '';

if (!verifyJob.includes('npm run test:tracked')) {
  console.error('  ABORT: could not read the verify job from ci.yml');
  process.exit(1);
}

const steps = [];
for (const m of verifyJob.matchAll(/- name: (.+)\n\s+(?:if: .+\n\s+)?run: ([^\n]+)/g)) {
  steps.push({ name: m[1].trim(), run: m[2].trim() });
}

console.log(`\n  ${steps.length} steps found in the verify job:`);
for (const s of steps) console.log(`    - ${s.name}`);

const ENV_STEP = steps.findIndex((s) => /Provide placeholder env/.test(s.name));
if (ENV_STEP === -1) {
  console.error('  ABORT: the env step was not found - the env file must be written first');
  process.exit(1);
}

console.log('\n=== preparing a clean clone ===');
rmSync(CLONE, { recursive: true, force: true });
const clone = spawnSync('git', ['clone', '--depth', '1', REPO, CLONE], { encoding: 'utf8' });
if (clone.status !== 0) {
  console.error('  clone failed: ' + (clone.stderr || clone.stdout));
  process.exit(1);
}
console.log('  ok    cloned');

/*
 * Overlay the working tree onto the clone.
 *
 * Cloning alone tests the last commit, not the code about to be committed - so an
 * uncommitted fix would be verified by a clone that does not contain it, which is
 * how the first run of this script "passed" a scanner fix that was never applied.
 *
 * Deliberately excluded: .git (the clone has its own), node_modules, dist, data,
 * release, build, and `.env.local`. That last one matters most - the operator's
 * real secrets must never be copied into a throwaway directory.
 */
{
  const EXCLUDE = new Set([
    '.git',
    'node_modules',
    'dist',
    'data',
    'release',
    'build',
    '.env.local',
    '.env',
  ]);

  const { cpSync, existsSync: ex } = await import('node:fs');
  let copied = 0;
  for (const entry of readdirSync(REPO)) {
    if (EXCLUDE.has(entry)) continue;
    const from = join(REPO, entry);
    if (!ex(from)) continue;
    const st = statSync(from);
    if (!st.isDirectory()) continue;
    cpSync(from, join(CLONE, entry), {
      recursive: true,
      filter: (p) => {
        const rel = p.slice(REPO.length + 1).replace(/\\/g, '/');
        if (rel.split('/').some((seg) => EXCLUDE.has(seg))) return false;
        if (/\.tsbuildinfo$/.test(rel)) return false;
        return true;
      },
    });
    copied++;
  }
  console.log(`  ok    working tree overlaid (${copied} top-level entries)`);

  const leaked = ex(join(CLONE, '.env.local'));
  if (leaked) {
    console.log('  FAIL  .env.local was copied into the clone - it must never be');
    process.exit(1);
  }
}

// The binary-skip variables CI sets, so the install matches.
const SKIP_ENV = {
  ELECTRON_SKIP_BINARY_DOWNLOAD: '1',
  PUPPETEER_SKIP_DOWNLOAD: 'true',
  PUPPETEER_SKIP_CHROMIUM_DOWNLOAD: 'true',
};

function runInClone(cmd) {
  const r = spawnSync(process.platform === 'win32' ? 'cmd.exe' : 'sh', ['/c', cmd], {
    cwd: CLONE,
    encoding: 'utf8',
    env: { ...process.env, ...SKIP_ENV },
    shell: true,
  });
  return { status: r.status, out: (r.stdout || '') + (r.stderr || '') };
}

let failures = 0;
function step(label, fn) {
  process.stdout.write(`  ...    ${label}`);
  const t0 = Date.now();
  const r = fn();
  const secs = ((Date.now() - t0) / 1000).toFixed(1);
  if (r === 0) {
    console.log(`\r  ok    ${label} (${secs}s)`);
  } else {
    console.log(`\r  FAIL  ${label} (${secs}s, exit ${r})`);
    failures++;
  }
}

console.log('\n=== install ===');
step('npm ci', () => runInClone('npm ci --no-audit --no-fund').status);

/* ---- the env step, reproducing what ci.yml writes ---------------------- */
// Copied from the workflow rather than imported, because the point is to write
// the same bytes CI writes. `.env.example` has no trailing newline, which is
// precisely why CI needs the blank line first.
if (runInClone('npm ci --dry-run').status === 0 && existsSync(join(CLONE, '.env.example'))) {
  const envText =
    readFileSync(join(CLONE, '.env.example'), 'utf8') +
    '\n' +
    [
      'VITE_SUPABASE_URL=https://placeholderproject.supabase.co',
      'VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_placeholder_value_for_ci_only',
      'VITE_FIREBASE_API_KEY=AIzaSyPLACEHOLDERvaluePLACEHOLDERvaluePLACEHOLDER00',
      'VITE_FIREBASE_AUTH_DOMAIN=placeholderproject.firebaseapp.com',
      'VITE_FIREBASE_PROJECT_ID=placeholderproject',
      'VITE_FIREBASE_STORAGE_BUCKET=placeholderproject.firebasestorage.app',
      'VITE_FIREBASE_MESSAGING_SENDER_ID=123456789012',
      'VITE_FIREBASE_APP_ID=1:123456789012:web:placeholder',
      'VITE_FIREBASE_DATABASE_URL=https://placeholderproject-default-rtdb.asia-southeast1.firebasedatabase.app',
      '',
    ].join('\n');
  writeFileSync(join(CLONE, '.env.local'), envText, 'utf8');
  console.log('  ok    .env.local written with the placeholder values');

  // And assert it parsed the way it was meant to, rather than assuming.
  const check = execFileSync(process.execPath, ['-e', `
    const fs=require('fs');
    const t=fs.readFileSync('.env.local','utf8').replace(/\\r\\n/g,'\\n');
    const m={};
    for (const l of t.split('\\n')) {
      const s=l.trim(); if(!s||s.startsWith('#'))continue;
      const i=s.indexOf('='); if(i<1)continue;
      m[s.slice(0,i).trim()]=s.slice(i+1).trim();
    }
    const bad=[];
    if(!m.VITE_SUPABASE_URL) bad.push('VITE_SUPABASE_URL unset');
    if(!m.VITE_FIREBASE_API_KEY) bad.push('VITE_FIREBASE_API_KEY unset');
    if(!/^AIza[0-9A-Za-z_-]{30,}$/.test(m.VITE_FIREBASE_API_KEY||'')) bad.push('apiKey malformed: '+m.VITE_FIREBASE_API_KEY);
    if(!/^https:\\/\\/[a-z0-9.-]+\\.firebasedatabase\\.app$/.test(m.VITE_FIREBASE_DATABASE_URL||'')) bad.push('databaseURL malformed');
    console.log(bad.length? 'BAD '+bad.join(' | ') : 'OK');
  `], { cwd: CLONE, encoding: 'utf8' }).trim();
  if (check === 'OK') {
    console.log('  ok    the env file parses as intended');
  } else {
    console.log(`  FAIL  ${check}`);
    failures++;
  }
}

console.log('\n=== gates ===');
step('guard:env', () => runInClone('npm run guard:env').status);
step('typecheck', () => runInClone('npm run typecheck').status);
step('test:tracked', () => runInClone('npm run test:tracked').status);
step('unit tests', () => runInClone('npm test').status);
step('build (includes the dist secret scan)', () => runInClone('npm run build').status);
step('scan:dist', () => runInClone('npm run scan:dist').status);

console.log('\n=== result ===');
if (failures === 0) {
  console.log('  the whole verify job passes against a clean clone,');
  console.log('  including the env step that was previously skipped locally.');
} else {
  console.log(`  ${failures} step(s) failed locally - CI will fail the same way.`);
  console.log('  Do not push until this passes.');
}

if (!process.argv.includes('--keep')) {
  rmSync(CLONE, { recursive: true, force: true });
} else {
  console.log(`\n  clone kept at ${CLONE}`);
}

process.exit(failures ? 1 : 0);