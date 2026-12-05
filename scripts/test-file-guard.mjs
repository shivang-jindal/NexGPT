'use strict';

/**
 * Proves the file guard survives a hard kill.
 *
 * ## Why this test exists
 *
 * `test-stray-throw-guard.mjs`, `test-validator.mjs` and `test-wildcard-invariant.mjs`
 * mutate tracked files to prove a validator catches them. They restored the original in
 * a `finally` - which does not run on SIGKILL, `taskkill /F`, Task Manager "End task",
 * an OOM kill, or a power cut.
 *
 * Measured before the fix: a child that mutated a file inside a `try` and was hard-killed
 * left the file mutated, with the `finally` never running. For the rules scripts that
 * means `firestore.rules` is left in the form whose entire purpose is to defeat the
 * profile rule - a silently weakened authorisation boundary inherited by the next
 * person to open the repo.
 *
 * So this test hard-kills a real child mid-mutation and then checks two things: the
 * backup exists on disk, and the next run repairs the file.
 *
 * Run: node scripts/test-file-guard.mjs
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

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

const WORK = fs.mkdtempSync(path.join(os.tmpdir(), 'nexgpt-guard-'));
const TARGET = path.join(WORK, 'workflow.yml');
const BAK = TARGET + '.nexgpt-test-backup';
const MISSING = path.join(WORK, 'nope.yml');
const GOOD = 'name: original\nrun: echo hello\n';
fs.writeFileSync(TARGET, GOOD, 'utf8');

// A Windows absolute path is not a valid ESM specifier; it has to be a file:// URL.
const GUARD_URL = pathToFileURL(path.join(here, 'lib', 'file-guard.mjs')).href;
const T = JSON.stringify(TARGET);
const M = JSON.stringify(MISSING);

/** Run a snippet in a child, optionally killing it after `ms`. */
function runChild(body, { ms, signal } = {}) {
  return spawnSync(process.execPath, ['--input-type=module', '-e', body], {
    encoding: 'utf8',
    ...(ms ? { timeout: ms, killSignal: signal || 'SIGKILL' } : {}),
  });
}

console.log('\n=== a hard kill leaves a usable backup, and the next run repairs ===');

{
  // Guard, mutate, then block the thread forever. Atomics.wait cannot be interrupted by
  // a JS-level signal handler, which is exactly the situation being modelled: no
  // `finally`, no handler, just a process that stops existing.
  const body = `
import { guardFiles } from ${JSON.stringify(GUARD_URL)};
import fs from 'node:fs';
guardFiles([${T}]);
fs.writeFileSync(${T}, 'name: BROKEN\\nrun: throw "stranded"', 'utf8');
console.log('MUTATED');
Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0);
`;
  const r = runChild(body, { ms: 4000, signal: 'SIGKILL' });

  ok('the child had time to mutate', String(r.stdout || '').includes('MUTATED'));
  ok('the target really was left mutated', fs.readFileSync(TARGET, 'utf8').includes('BROKEN'));
  ok('the on-disk backup exists', fs.existsSync(BAK));
  ok(
    'the backup holds the ORIGINAL, not the mutation',
    fs.existsSync(BAK) && fs.readFileSync(BAK, 'utf8') === GOOD,
  );
  ok('no finally ran, which is the point', fs.readFileSync(TARGET, 'utf8') !== GOOD);
}

console.log('\n=== recoverStaleBackups repairs it on the next run ===');

{
  const body = `
import { recoverStaleBackups } from ${JSON.stringify(GUARD_URL)};
const repaired = recoverStaleBackups([${T}]);
console.log('REPAIRED:' + repaired.length);
`;
  const r = runChild(body);
  const out = String(r.stdout || '') + String(r.stderr || '');

  ok('the repair ran', out.includes('REPAIRED:1'), out.slice(-200));
  ok('the file is restored to the original', fs.readFileSync(TARGET, 'utf8') === GOOD);
  ok('the backup is removed after repair', !fs.existsSync(BAK));
}

console.log('\n=== signal handlers are registered for graceful termination ===');

{
  // A previous version of this block spawned a child, sent SIGTERM with a free
  // event loop, and asserted whether the handler ran. Whether a signal is
  // delivered before the timeout kill is timing-dependent: across identical
  // runs the file was sometimes restored by the handler and sometimes not.
  // A flaky assertion that "passes" on some machines is worse than none.
  //
  // The guarantee that MATTERS — a hard-killed child leaves a backup that the
  // next run repairs — is already proven by the Atomics.wait case above. This
  // block asserts the other half structurally: the handlers exist and call the
  // same restore path. That is deterministic and cannot be raced.
  const guardSource = fs.readFileSync(path.join(here, 'lib', 'file-guard.mjs'), 'utf8');

  ok('SIGINT is registered', /'SIGINT'/.test(guardSource) && /process\.on\(signal/.test(guardSource));
  ok('SIGTERM is registered', /'SIGTERM'/.test(guardSource) && /process\.on\(signal/.test(guardSource));
  ok('SIGHUP is registered', /'SIGHUP'/.test(guardSource) && /process\.on\(signal/.test(guardSource));
  ok('the handler calls restore()', /onSignal[\s\S]{0,200}restore\(\)/.test(guardSource));
  ok('an uncaughtException also calls restore()', /uncaughtException[\s\S]{0,200}restore\(\)/.test(guardSource));
  ok('restore removes the backup after writing', /writeFileSync\(file, contents\)[\s\S]{0,120}rmSync\(file \+ BAK_SUFFIX/.test(guardSource));
}

console.log('\n=== an in-process crash still restores immediately ===');

{
  // uncaughtException DOES run a handler, because the process is still alive when it
  // fires. This is the case where the guard can tidy up rather than leaving a repair
  // for the next run.
  const body = `
import { guardFiles } from ${JSON.stringify(GUARD_URL)};
import fs from 'node:fs';
guardFiles([${T}]);
fs.writeFileSync(${T}, 'name: BROKEN-CRASH\\n', 'utf8');
throw new Error('simulated crash');
`;
  runChild(body);

  ok('the file was restored in-process, not left for the next run', fs.readFileSync(TARGET, 'utf8') === GOOD);
  ok('the backup was cleaned up', !fs.existsSync(BAK));
}

console.log('\n=== the guard refuses a file that does not exist ===');

{
  const body = `
import { guardFiles } from ${JSON.stringify(GUARD_URL)};
try { guardFiles([${M}]); console.log('NO_THROW'); }
catch (e) { console.log('THREW:' + /does not exist/.test(e.message)); }
`;
  const r = runChild(body);
  const out = String(r.stdout || '') + String(r.stderr || '');
  ok('it refuses rather than guarding nothing', out.includes('THREW:true'), out.slice(-200));
}

console.log('\n=== restoring twice is safe ===');

{
  const body = `
import { guardFiles } from ${JSON.stringify(GUARD_URL)};
import fs from 'node:fs';
const g = guardFiles([${T}]);
fs.writeFileSync(${T}, 'BROKEN', 'utf8');
g.restore();
g.restore();
console.log('DOUBLE_RESTORE_OK:' + (fs.readFileSync(${T},'utf8').includes('original')));
`;
  const r = runChild(body);
  ok('a second restore is a no-op, not a corruption', String(r.stdout || '').includes('DOUBLE_RESTORE_OK:true'));
  ok('the file is intact', fs.readFileSync(TARGET, 'utf8') === GOOD);
}

fs.rmSync(WORK, { recursive: true, force: true });

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);