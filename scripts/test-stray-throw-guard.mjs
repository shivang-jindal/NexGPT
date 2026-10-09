// Prove the harness catches a stranded statement in the CI step.
//
// A check that cannot fail is not a check. The bug that motivated this harness - a
// stray `throw` at the end of the step's run block, left by a partial block
// replacement - is re-introduced, and the harness must go red.
//
// It must fail for the right reason too: reporting the stray line, not some
// incidental difference.
import { readFileSync, writeFileSync } from 'node:fs';

const WORKFLOW = '.github/workflows/ci.yml';
const original = readFileSync(WORKFLOW, 'utf8');
const eol = original.includes('\r\n') ? '\r\n' : '\n';

const ANCHOR = [
  '          } finally {',
  '            Stop-Process -Id $proc.Id -Force -ErrorAction SilentlyContinue',
  '          }',
].join(eol);

if (!original.includes(ANCHOR)) {
  console.error('  ABORT: the anchor was not found as written');
  process.exit(1);
}

const broken = original.replace(
  ANCHOR,
  [
    '          } finally {',
    '            Stop-Process -Id $proc.Id -Force -ErrorAction SilentlyContinue',
    '          }',
    '          throw "sidecar did not become healthy"',
  ].join(eol),
);

if (broken === original) {
  console.error('  ABORT: could not produce the mutation');
  process.exit(1);
}

console.log('  re-introducing the stranded throw');
writeFileSync(WORKFLOW, broken, 'utf8');

let failed = false;
let output = '';
try {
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
}

writeFileSync(WORKFLOW, original, 'utf8');
console.log('  original restored');

if (!failed) {
  console.log('  FAIL  the harness passed with a stranded throw in the step');
  process.exit(1);
}

const named = /does not end with a closing brace/.test(output);
console.log('  harness failed: ' + failed);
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