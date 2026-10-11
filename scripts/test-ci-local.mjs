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
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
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
  // No `shell: true`: the command is already a single string, and pairing that
  // with an args array is what Node 24 deprecates as DEP0190.
  const r = spawnSync(process.platform === 'win32' ? 'cmd.exe' : 'sh', ['/c', cmd], {
    cwd: CLONE,
    encoding: 'utf8',
    env: { ...process.env, ...SKIP_ENV },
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

/* -------------------------------------------------------------------------- */
/* The server steps                                                        */
/*                                                                            */
/* CI starts the sidecar and runs the API suites against it. Reproducing only  */
/* the gate chain missed exactly that, and the next CI failure landed there.    */
/* -------------------------------------------------------------------------- */
console.log('\n=== the sidecar step, run exactly as CI runs it ===');
//
// This executes the `run:` body extracted from ci.yml, as PowerShell.
//
// The previous phase reimplemented the step in Node, which made a class of bug
// invisible: a stray `throw` stranded at the end of the run block by a partial
// block replacement. The harness ran the npm commands and reported green while CI
// failed on a line the harness never executed.

/**
 * Pulls a step's `run:` body out of the workflow, dedented.
 *
 * A literal block (`run: |`) keeps its indentation, and the body ends at the first
 * line indented no further than the `run:` key itself.
 */
function stepBody(name) {
  const src = readFileSync(join(REPO, '.github/workflows/ci.yml'), 'utf8').replace(/\r\n/g, '\n');
  const all = src.split('\n');
  const at = all.findIndex((l) => l.trim() === '- name: ' + name);
  if (at === -1) throw new Error('step not found in ci.yml: ' + name);
  const runAt = all.findIndex((l, i) => i > at && l.trim() === 'run: |');
  if (runAt === -1) throw new Error('no literal run: block in step: ' + name);
  const indent = all[runAt].search(/\S/);
  const out = [];
  for (let i = runAt + 1; i < all.length; i++) {
    if (all[i].trim() === '') { out.push(''); continue; }
    if (all[i].search(/\S/) <= indent) break;
    // Strip the block indentation plus the two spaces YAML adds under it.
    out.push(all[i].slice(indent + 2));
  }
  return out.join('\n');
}

// The step is now just the two test invocations: each suite starts its own sidecar
// on a private port (scripts/testSidecar.mjs), so there is no shared process, no
// RUNNER_TEMP log to capture, and no try/finally to leak.
//
// The old shape asserted the body ended with a closing brace, because the step used
// to wrap a Start-Process in try/finally. That assertion is gone with the syntax it
// was checking: a brace check would now reject the correct body, and a check that
// only rejects correct input is worse than none.
const SIDECAR_STEP = 'Upload API tests';

try {
  const script = stepBody(SIDECAR_STEP);

  // Structural check: both upload suites must run, and every test invocation in the
  // step must be followed by a guard that turns a red result into a failed step.
  //
  // The guard count is compared against ALL `npm run test:` invocations, not against
  // the upload suites. It used to be the latter, which silently assumed the step only
  // ever ran those two - so adding a third suite here produced "3 guard(s) for 2
  // suite(s)" and a red build for a step that was completely correct.
  const uploads = (script.match(/npm run test:uploads:/g) || []).length;
  if (uploads === 2) {
    console.log('  ok    the step runs both upload suites');
  } else {
    console.log('  FAIL  expected 2 upload suite invocations, found ' + uploads);
    failures++;
  }

  const invocations = (script.match(/npm run test:/g) || []).length;
  const guards = (script.match(/\$LASTEXITCODE -ne 0/g) || []).length;
  if (guards === invocations) {
    console.log('  ok    every test failure throws (' + invocations + ' invocation(s))');
  } else {
    console.log('  FAIL  ' + guards + ' guard(s) for ' + invocations + ' invocation(s)');
    failures++;
  }

  // No leftover process management: if this ever starts booting a sidecar again,
  // that reintroduces the CI-vs-local configuration gap this replaced.
  if (/Start-Process|\$proc\b/.test(script)) {
    console.log('  FAIL  the step still manages a sidecar process; the suites own that now');
    failures++;
  } else {
    console.log('  ok    the step leaves the sidecar lifecycle to the suites');
  }

  // A brace standing alone on a line means a block was only half replaced - the exact
  // defect that stranded a `throw` here once. It is a PowerShell syntax error, so
  // executing the step would also catch it, but only as "exited 1", which says nothing
  // about the cause. Reported before the run so the failure is self-diagnosing.
  const orphanBrace = script.split('\n').find((l) => /^\s*\}\s*$/.test(l));
  if (orphanBrace) {
    console.log('  FAIL  the run block contains an orphaned closing brace: ' + JSON.stringify(orphanBrace));
    failures++;
  } else {
    console.log('  ok    no orphaned closing brace in the run block');
  }

  // RUNNER_TEMP must exist before the step redirects into it.
  const runnerTemp = join(CLONE, 'runner-temp');
  fs.mkdirSync(runnerTemp, { recursive: true });

  const ps1 = join(CLONE, 'sidecar-step.ps1');
  writeFileSync(ps1, script, 'utf8');

  const win = process.platform === 'win32';
  const runner = process.env.WEXGPT_PS || (win ? 'powershell.exe' : 'pwsh');
  const args = win ? ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', ps1] : [ps1];
  const r = spawnSync(runner, args, {
    cwd: CLONE,
    encoding: 'utf8',
    env: {
      ...process.env,
      ...SKIP_ENV,
      RUNNER_TEMP: runnerTemp,
    },
    timeout: 180_000,
  });

  const outText = String(r.stdout || '').trim();
  const errText = String(r.stderr || '').trim();
  if (outText) {
    console.log('  --- step output (tail) ---');
    console.log(outText.split(/\r?\n/).slice(-12).map((l) => '    ' + l).join('\n'));
  }
  if (errText) {
    console.log('  --- step stderr (tail) ---');
    console.log(errText.split(/\r?\n/).slice(-12).map((l) => '    ' + l).join('\n'));
  }

  if (r.status === 0) {
    console.log('  ok    the sidecar step exited 0');
  } else {
    console.log('  FAIL  the sidecar step exited ' + r.status + (r.signal ? ' (signal ' + r.signal + ')' : ''));
    failures++;
  }
} catch (err) {
  console.log('  FAIL  could not run the sidecar step: ' + (err && err.message));
  failures++;
}
console.log('\n=== result ===');
if (failures === 0) {
  console.log('  the whole verify job passes against a clean clone,');
  console.log('  including the env step that was previously skipped locally.');
} else {
  console.log(`  ${failures} step(s) failed locally - CI will fail the same way.`);
  console.log('  Do not push until this passes.');
}

/**
 * Removes the clone, tolerating a child that has not finished dying.
 *
 * A single rmSync failed with EPERM: on Windows a file cannot be removed while
 * any handle refers to it, and the detached sidecar still held its redirected
 * stdout/stderr open. rmSync retries for sharing violations, but it cannot wait
 * for an unrelated process to exit.
 *
 * A leftover temp directory is untidy rather than a failed run, so the last
 * attempt only warns.
 */
async function removeClone(dir) {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  for (const waitMs of [0, 300, 1000, 2500]) {
    if (waitMs) await sleep(waitMs);
    try {
      rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
      return true;
    } catch {
      /* still held; try again */
    }
  }
  console.log('  note  could not remove ' + dir + ' - it is still locked');
  return false;
}

if (!process.argv.includes('--keep')) {
  await removeClone(CLONE);
} else {
  console.log(`\n  clone kept at ${CLONE}`);
}

process.exit(failures ? 1 : 0);