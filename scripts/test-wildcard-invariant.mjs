/**
 * Prove the new wildcard invariant is actually enforced.
 *
 * Run: node scripts/test-wildcard-invariant.mjs
 *
 * `validate-rules.mjs` gained two checks about the shape of the recursive
 * wildcard. A check that cannot fail is not a check, so this reverts the
 * wildcard to the single-segment form and asserts the validator rejects it.
 *
 * That form is the one that caused the original hole: `**` matches zero segments,
 * so `/users/{uid}/{document=**}` also matched the profile document, and because
 * Firestore allows a write when any matching rule allows it, the wildcard's looser
 * condition silently beat the profile rule.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { guardFiles, recoverStaleBackups } from './lib/file-guard.mjs';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';

const RULES = 'firestore.rules';

// Repair anything a previous interrupted run left behind BEFORE the guard snapshots
// the file. Otherwise the guard would faithfully preserve the very breakage it was
// added to undo.
recoverStaleBackups([RULES]);

// Created for its side effect: an on-disk backup plus signal handlers, so an
// interrupted run leaves a repairable state rather than a silently weakened file.
const guard = guardFiles([RULES]);
void guard;
const CODE = 'scripts/test-rules-vs-code.mjs';

const hash = (f) => createHash('sha256').update(readFileSync(f)).digest('hex');
const before = { [RULES]: hash(RULES), [CODE]: hash(CODE) };

function run(script) {
  try {
    const out = execFileSync('node', [script], { stdio: 'pipe', encoding: 'utf8' });
    return { passed: true, output: out };
  } catch (err) {
    const e = err;
    return { passed: false, output: (e.stdout || '') + (e.stderr || '') };
  }
}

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

console.log('\n=== baseline ===');
for (const s of ['scripts/validate-rules.mjs', CODE]) {
  const r = run(s);
  ok(s + ' passes', r.passed, r.passed ? '' : r.output.split('\n').filter((l) => /FAIL/.test(l)).join(' | '));
}

console.log('\n=== the regression: revert the wildcard to one segment ===');

const original = readFileSync(RULES, 'utf8');
const reverted = original.replace(
  /match \/users\/\{uid\}\/\{collection\}\/\{document=\*\*\}/,
  'match /users/{uid}/{document=**}',
);

if (reverted === original) {
  console.log('  SKIP  could not produce the single-segment mutation');
  fail++;
  console.log('  FAIL  (a skip counts as a failure)');
} else {
  writeFileSync(RULES, reverted, 'utf8');
  try {
    const v = run('scripts/validate-rules.mjs');
    ok(
      'validate-rules rejects the single-segment wildcard',
      !v.passed && /collection segment|single-segment wildcard/.test(v.output),
      v.passed ? 'the validator accepted it' : 'rejected, but not by the wildcard check',
    );

    const c = run(CODE);
    ok(
      'rules-vs-code rejects the single-segment wildcard',
      !c.passed,
      c.passed ? 'the code/rules suite accepted it' : 'rejected',
    );
    ok(
      'and it reports the wildcard, not something incidental',
      /wildcard/.test(c.output),
      c.output.split('\n').filter((l) => /FAIL/.test(l)).slice(0, 2).join(' | '),
    );
  } finally {
    writeFileSync(RULES, original, 'utf8');
}
}

console.log('\n=== the second regression: drop the profile rule entirely ===');
{
  // Without the profile block, the createdAt immutability guarantee has no
  // authority at all — the wildcard would then be the only thing in play.
  //
  // The `\r?` before each newline is load-bearing. Git rewrites line endings on
  // checkout according to `core.autocrlf`, so this same commit is LF in one working
  // tree and CRLF in another. With a bare `\n` the pattern matched only the LF case:
  // the mutation silently became a no-op on a CRLF checkout, and the suite reported
  // SKIP. Found by cloning the repository and running the suites there — the first
  // check that had seen the committed bytes rather than the working tree.
  const original2 = readFileSync(RULES, 'utf8');
  const stripped = original2.replace(
    /match \/users\/\{uid\} \{[\s\S]*?\r?\n {4}\}\r?\n/,
    '',
  );
  if (stripped === original2) {
    console.log('  SKIP  could not remove the profile block');
    fail++;
  } else {
    writeFileSync(RULES, stripped, 'utf8');
    try {
      const c = run(CODE);
      ok('rules-vs-code notices the missing profile rule', !c.passed, c.passed ? 'accepted' : 'rejected');
      const v = run('scripts/validate-rules.mjs');
      ok('validate-rules notices it too', !v.passed, v.passed ? 'accepted' : 'rejected');
    } finally {
    writeFileSync(RULES, original, 'utf8');
}
  }
}

console.log('\n=== originals restored ===');
{
  const same = hash(RULES) === before[RULES] && hash(CODE) === before[CODE];
  ok('both files are byte-identical to the originals', same);
  ok('the validator passes again', run('scripts/validate-rules.mjs').passed);
  ok('the code/rules suite passes again', run(CODE).passed);
}

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);