/**
 * Negative test for the Firebase rules validator.
 *
 * Run: node scripts/test-validator.mjs
 *
 * A validator that only ever passes is decoration. This mutates the real rule
 * files into four realistic mistakes and asserts the validator rejects each one.
 * The originals are restored afterwards and verified by hashing.
 *
 * Every case below corresponds to a mistake that parses cleanly and fails
 * quietly — which is precisely why they need explicit coverage rather than a
 * spot check of the happy path.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { guardFiles, recoverStaleBackups } from './lib/file-guard.mjs';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';

const RTDB = 'database.rules.json';
const FS = 'firestore.rules';

// Repair anything a previous interrupted run left behind BEFORE the guard snapshots
// the file. Otherwise the guard would faithfully preserve the very breakage it was
// added to undo.
recoverStaleBackups([RTDB, FS]);

// Created for its side effect: an on-disk backup plus signal handlers, so an
// interrupted run leaves a repairable state rather than a silently weakened file.
const guard = guardFiles([RTDB, FS]);
void guard;

const hash = (f) => createHash('sha256').update(readFileSync(f)).digest('hex');
const before = { [RTDB]: hash(RTDB), [FS]: hash(FS) };

function runValidator() {
  try {
    execFileSync('node', ['scripts/validate-rules.mjs'], { stdio: 'pipe' });
    return { passed: true, output: '' };
  } catch (err) {
    return { passed: false, output: `${err.stdout || ''}${err.stderr || ''}` };
  }
}

let pass = 0;
let fail = 0;
function expectRejected(label, output) {
  if (output) {
    pass++;
    console.log('  ok    ' + label);
  } else {
    fail++;
    console.log('  FAIL  ' + label + ' — the validator accepted a broken rule file');
  }
}

/**
 * Replace a rule value in the RTDB file, matching on the key rather than on the
 * whole surrounding block. An earlier version of this test anchored on the root
 * block appearing at the top of the object; it sits at the END, after `users`,
 * so the mutation silently produced no change and the case skipped itself.
 * A silently-skipped case is worse than an absent one, so `mutate` reports when
 * a mutation is a no-op instead of letting it vanish.
 */
function mutate(file, replacements) {
  const original = readFileSync(file, 'utf8');
  let next = original;
  const applied = [];
  const missed = [];
  for (const [pattern, to] of replacements) {
    if (pattern.test(next)) {
      next = next.replace(pattern, to);
      applied.push(String(pattern));
    } else {
      missed.push(String(pattern));
    }
  }
  return { original, next, applied, missed };
}

function withFile(file, replacements, label) {
  const { original, next, applied, missed } = mutate(file, replacements);
  if (!applied.length) {
    console.log(`  SKIP  could not produce the ${label} mutation`);
    console.log('        no rule value matched any of: ' + missed.join(' | '));
    fail++;
    console.log('  FAIL  (a skip counts as a failure, not a pass)');
    return;
  }
  writeFileSync(file, next);
  try {
    expectRejected(label, runValidator().output);
  } finally {
    writeFileSync(file, original);
  }
}

console.log('\n=== baseline ===');
{
  const r = runValidator();
  if (r.passed) {
    pass++;
    console.log('  ok    the real rule files pass');
  } else {
    fail++;
    console.log('  FAIL  the real rule files do not pass:\n' + r.output);
  }
}

console.log('\n=== realistic mistakes ===');

/*
 * 1. The dangerous one: the RTDB root left open, as Firebase's own test mode
 *    suggests when you first add rules. RTDB rules cascade and do NOT filter, so
 *    a permissive root hands over the entire database and no child rule can take
 *    it back.
 */
withFile(
  RTDB,
  [
    [/("\.read":\s*)false/, '$1true'],
    [/("\.write":\s*)false/, '$1true'],
  ],
  'rejects an RTDB root that grants read+write to everyone',
);

/*
 * 2. A per-user rule that checks the user is signed in but never checks *which*
 *    user. Reads as correct at a glance; grants one operator another operator's
 *    data.
 */
withFile(
  RTDB,
  [[/auth != null && auth\.uid === \$uid/g, 'auth != null']],
  'rejects a per-user rule that never compares auth.uid to $uid',
);

/*
 * 3. Firestore losing its deny-by-default block — the change that makes every
 *    collection added next quarter public by default.
 */
withFile(
  FS,
  [
    [
      /match \/\{document=\*\*\} \{\s*allow read, write: if false;\s*\}/,
      'match /{document=**} { allow read, write: if true; }',
    ],
  ],
  'rejects a Firestore catch-all that allows everything',
);

/*
 * 4. A JSON "comment". Legal JSON, so every parser here accepts it, and Firebase
 *    rejects the whole deploy with an error that does not name the key.
 */
withFile(
  RTDB,
  [[/^\{\r?\n(\s*)"rules"/m, '{\n$1"//": "a note",\n$1"rules"']],
  'rejects an unknown top-level key Firebase would refuse to deploy',
);

console.log('\n=== originals restored ===');
{
  const sameRtdb = hash(RTDB) === before[RTDB];
  const sameFs = hash(FS) === before[FS];
  if (sameRtdb && sameFs) {
    pass++;
    console.log('  ok    both rule files are byte-identical to the originals');
  } else {
    fail++;
    console.log(`  FAIL  a rule file was not restored (rtdb=${sameRtdb} fs=${sameFs})`);
  }
  const final = runValidator();
  if (final.passed) {
    pass++;
    console.log('  ok    the validator passes again on the restored files');
  } else {
    fail++;
    console.log('  FAIL  the validator still fails after restore:\n' + final.output);
  }
}

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);