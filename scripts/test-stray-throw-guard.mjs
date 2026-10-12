// Prove the CI harness catches a stranded statement in the upload step.
//
// A check that cannot fail is not a check. The bug that motivated this harness - a
// stray `throw` at the end of a step's run block, left behind by a partial block
// replacement - is re-introduced here, and the harness must go red.
//
// It must also fail for the RIGHT reason. An earlier version of this file injected the
// stray line after a try/finally and asserted the harness complained about the missing
// closing brace. That assertion stopped being true when the step was simplified to two
// test invocations, and the file then aborted with "the anchor was not found as written"
// - which reads as "this test is broken" rather than "the thing it guards is gone".
//
// So the anchor is the current last line of the step, and the expected complaint is the
// one the harness actually raises today: an orphaned closing brace left by a partial
// replacement. That is the same defect class, expressed in the syntax that exists.
//
// The workflow is restored before this script exits, including on the failure paths.
//
// Run: node scripts/test-stray-throw-guard.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { guardFiles, recoverStaleBackups } from './lib/file-guard.mjs';

const WORKFLOW = '.github/workflows/ci.yml';

// Repair anything a previous hard kill left behind BEFORE reading the file, so this
// script never mutates an already-broken workflow and never leaves its own behind.
recoverStaleBackups([WORKFLOW]);

const guard = guardFiles([path.resolve(WORKFLOW)]);
const original = fs.readFileSync(WORKFLOW, 'utf8');
const eol = original.includes('\r\n') ? '\r\n' : '\n';

// Anchor on the step's final statement, whatever it happens to be today. Written as
// two lines because the block-scalar indentation has to match exactly.
const TAIL = ['          if ($LASTEXITCODE -ne 0) { throw "upload client contract failed" }'].join(eol);

if (!original.includes(TAIL)) {
  console.error('  ABORT: the anchor was not found as written');
  console.error('  The upload step no longer ends with this statement.');
  console.error('  Update TAIL to match, or delete this guard if the step is gone entirely.');
  process.exit(1);
}

// Two defects injected at once, both from the same partial replacement: a stray throw
// and the orphaned brace that would have been part of the old try/finally.
const broken = original.replace(
  TAIL,
  [
    TAIL,
    '',
    '          }',
    '          throw "sidecar did not become healthy"',
  ].join(eol),
);

if (broken === original) {
  console.error('  ABORT: could not produce the mutation');
  process.exit(1);
}

console.log('  re-introducing the stranded throw and orphaned brace');

let failed = false;
let output = '';
try {
  fs.writeFileSync(WORKFLOW, broken, 'utf8');

  const { execFileSync } = await import('node:child_process');
  execFileSync(process.execPath, ['scripts/test-ci-local.mjs'], {
    stdio: 'pipe',
    encoding: 'utf8',
    timeout: 900_000,
  });
} catch (err) {
  failed = true;
  const e = err;
  output = (e.stdout || '') + (e.stderr || '');
} finally {
  // Restore unconditionally. A restored workflow is the whole point of this file; if
  // it is left mutated, the next person to run the suite is debugging someone else's
  // broken workflow instead of their own change.
  guard.restore();
  console.log('  original restored');
}

const restored = fs.readFileSync(WORKFLOW, 'utf8') === original;
if (!restored) {
  console.error('  FAIL  the workflow was not restored');
  process.exit(1);
}
console.log('  ok    the workflow is byte-identical to how it started');

if (!failed) {
  console.log('  FAIL  the harness passed with a stranded throw in the step');
  process.exit(1);
}

console.log('  harness failed: ' + failed);

const named = /orphaned closing brace/.test(output);
console.log('  and named the cause: ' + named);
if (!named) {
  console.log('  --- harness output ---');
  console.log(
    output
      .split(/\r?\n/)
      .filter((l) => /FAIL/.test(l))
      .slice(0, 6)
      .map((l) => '    ' + l)
      .join('\n'),
  );
  console.error('  FAIL  it failed, but not for the reason it was written for');
  process.exit(1);
}

console.log('  ok    the stranded statement is caught and named');
process.exit(0);