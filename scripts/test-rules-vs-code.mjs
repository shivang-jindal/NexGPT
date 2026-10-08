/**
 * Checks the security rules against the documents the code actually writes.
 *
 * Run: node scripts/test-rules-vs-code.mjs
 *
 * ## Why this exists
 *
 * The rules were written from the schema described in their own comments, then the
 * code was written separately. Nothing ever checked the two against each other, so
 * they drifted — and the drift was invisible, because a denial looks exactly like
 * success to the caller.
 *
 * Tracing the profile write by hand found the first one: `firestore.rules` makes
 * `createdAt` immutable on update, while `pushProfile` sent a fresh
 * `Timestamp.now()` on every call. The first sign-in created the document; every
 * sign-in after that was denied.
 *
 * ## What this does and does not prove
 *
 * It evaluates the rule conditions against documents shaped like the ones the code
 * produces, which catches disagreement between rules and code — the failure mode
 * that actually happened.
 *
 * It does NOT prove the rules compile or are syntactically valid to Firebase. Only
 * deploying, or the Rules playground, does that. `java` is not installed here, so
 * the emulator cannot run.
 */
import { readFileSync } from 'node:fs';

const rules = readFileSync('firestore.rules', 'utf8');
const syncSrc = readFileSync('src/shared/services/firebase/sync.ts', 'utf8');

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

/* -------------------------------------------------------------------------- */
/* A small evaluator for the specific conditions these rules use.               */
/*                                                                              */
/* Not a Firestore engine. It models exactly the expressions in firestore.rules  */
/* so that a change to either side shows up as a failure here.                  */
/* -------------------------------------------------------------------------- */

/**
 * Distinct sentinels. Two documents need two different timestamps: a single shared
 * string made "a fresh timestamp on update" compare equal to the stored one, and
 * the bug appeared not to exist.
 */
const ts = (n) => `timestamp#${n}`;

const hasAll = (obj, keys) => keys.every((k) => Object.prototype.hasOwnProperty.call(obj, k));
const isTimestamp = (v) => typeof v === 'string' && v.startsWith('timestamp#');
const sizeOf = (obj) => JSON.stringify(obj).length;

/**
 * Evaluate a write against the conditions in firestore.rules.
 *
 * `patch` is what the code sends. Firestore merges it over `prior` to form
 * `request.resource.data`, and that merged document is what the rules see — not
 * the patch. So `updateDoc(ref, fields)` that omits `createdAt` still leaves
 * `request.resource.data.createdAt` holding the stored value, and the immutability
 * check passes. Modelling it as the patch made the fix look broken.
 */
function evalWriteRule(prior, patch, path) {
  const isCreate = prior === null;
  // request.resource.data
  const next = isCreate ? { ...patch } : { ...prior, ...patch };

  // match /users/{uid}/{collection}/{document=**}
  //
  // A collection segment is required, so this does NOT match the profile
  // document at `users/{uid}`. Modelled explicitly because getting it wrong is
  // exactly what let the wildcard quietly override the profile rule.
  const isSubcollection = path.split('/').length >= 3;
  const wildcardCreateUpdate =
    isSubcollection &&
    hasAll(next, ['createdAt']) &&
    isTimestamp(next.createdAt) &&
    sizeOf(next) < 1048576;

  // match /users/{uid} — the profile
  let profileCreate = false;
  let profileUpdate = false;
  if (path === 'users/uid') {
    // Firestore scopes `allow create` to creates and `allow update` to updates.
    // Gating on isCreate matters: without it, an update carrying uid plus a
    // timestamp createdAt satisfied `allow create`, and the resend case appeared
    // allowed — which is precisely the case this suite exists to catch.
    profileCreate =
      isCreate &&
      hasAll(next, ['uid', 'createdAt']) &&
      next.uid === 'uid' &&
      isTimestamp(next.createdAt);
    profileUpdate =
      !isCreate && next.uid === 'uid' && next.createdAt === prior.createdAt;
  }

  return {
    allowed: wildcardCreateUpdate || profileCreate || profileUpdate,
    via: wildcardCreateUpdate
      ? 'users/{uid}/{document=**}'
      : profileCreate || profileUpdate
        ? 'users/{uid}'
        : 'none',
  };
}

/* -------------------------------------------------------------------------- */
console.log('\n=== the profile write, as the code performs it ===');

{
  const first = {
    uid: 'uid',
    email: 'a@b.c',
    displayName: 'Shivang',
    photoURL: null,
    createdAt: ts(1),
  };
  const r1 = evalWriteRule(null, first, 'users/uid');
  ok('first sign-in creates the profile', r1.allowed, 'denied via ' + r1.via);

  // The bug: a second call that resends a *fresh* createdAt.
  const second = { ...first, displayName: 'Shivang Jindal', createdAt: ts(2) };
  const r2 = evalWriteRule(first, second, 'users/uid');
  ok(
    'resending createdAt on update is DENIED by the profile rule',
    !r2.allowed && r2.via === 'none',
    'allowed via ' + r2.via + ' — the wildcard must not be able to allow this',
  );

  // The fix: an updateDoc patch that does not mention createdAt. Firestore merges,
  // so the rule still compares against the stored value and it matches.
  const update = {
    uid: 'uid',
    email: 'a@b.c',
    displayName: 'Shivang Jindal',
    photoURL: null,
  };
  const r3 = evalWriteRule(first, update, 'users/uid');
  ok('updating without createdAt is allowed', r3.allowed, 'denied via ' + r3.via);
}

console.log('\n=== pushProfile complies ===');
{
  // The rule maths above proves the rule is strict. Only these prove the code
  // complies — a correct rule and a non-compliant client is still broken.
  ok(
    'updateDoc is used for the existing-document path',
    /if \(prior\.exists\(\)\) \{\s*await updateDoc/.test(syncSrc),
    'no updateDoc branch found in pushProfile',
  );
  ok(
    'createdAt is confined to the create path',
    /setDoc\(ref, \{ \.\.\.fields, createdAt: Timestamp\.now\(\) \}\)/.test(syncSrc),
    'createdAt is not confined to setDoc',
  );
  ok('the profile is read before writing', /const prior = await getDoc\(ref\)/.test(syncSrc));
  ok(
    'the two paths are branch, not merge-with-createdAt',
    !/merge: true/.test(syncSrc),
    'a merge would carry createdAt into the update path again',
  );
}

console.log('\n=== createdAt is preserved for collection records ===');
{
  const prior = { id: 'a1', name: 'Saree', createdAt: ts(1), updatedAt: ts(1) };
  const unchanged = { id: 'a1', name: 'Saree', createdAt: ts(1), updatedAt: ts(2) };
  ok('an updated record still validates', evalWriteRule(prior, unchanged, 'users/uid/stockItems/a1').allowed);

  ok(
    'the writer takes createdAt from the stored document',
    /priorCreatedAt \?\? now/.test(syncSrc),
    'no preserved-createdAt fallback found',
  );
  ok('updatedAt carries the change time', /updatedAt/.test(syncSrc));
}

console.log('\n=== every write carries the fields the rules require ===');
{
  const record = { id: 'a1', name: 'Cotton saree', qty: 12, createdAt: ts(1), updatedAt: ts(1) };
  ok(
    'a well-formed record is accepted',
    evalWriteRule(null, record, 'users/uid/stockItems/a1').allowed,
  );
  ok(
    'a missing createdAt is denied',
    !evalWriteRule(null, { id: 'a1' }, 'users/uid/stockItems/a1').allowed,
  );
}

console.log('\n=== the size ceiling is real ===');
{
  const small = { id: 'a1', note: 'x'.repeat(1000), createdAt: ts(1), updatedAt: ts(1) };
  ok('a normal record is under 1 MiB', evalWriteRule(null, small, 'users/uid/stockItems/a1').allowed);

  const huge = { id: 'a1', blob: 'x'.repeat(1048600), createdAt: ts(1), updatedAt: ts(1) };
  ok(
    'a record over 1 MiB is denied',
    !evalWriteRule(null, huge, 'users/uid/stockItems/a1').allowed,
    'the size limit would not stop an oversized write',
  );
}

console.log('\n=== the settings singleton uses a valid path ===');
{
  ok('written under users/{uid}/settings/current', /collection: 'settings'/.test(syncSrc));
  ok(
    'read from the same place',
    /getDocs\(collection\(db, 'users', uid, 'settings'\)\)/.test(syncSrc),
  );
  const settings = { operatorName: 'Shivang Jindal', createdAt: ts(1), updatedAt: ts(1) };
  ok(
    'the singleton validates against the wildcard rule',
    evalWriteRule(null, settings, 'users/uid/settings/current').allowed,
  );
}

console.log('\n=== coverage of the paths the code writes ===');
{
  ok(
    'the wildcard requires a collection segment',
    /match \/users\/\{uid\}\/\{collection\}\/\{document=\*\*\}/.test(rules),
    'a single-segment wildcard would match users/{uid} and defeat the profile rule',
  );
  ok(
    'no single-segment wildcard remains',
    !/match \/users\/\{uid\}\/\{document=\*\*\}/.test(rules),
  );

  // `counters` is a deliberate literal block: it is the one place a value may
  // move forward by exactly one, which a recursive wildcard cannot express. Any
  // OTHER literal collection block would mean the wildcard stopped covering what
  // the code writes, so this permits exactly that one and no more.
  const literals = [...rules.matchAll(/match \/users\/\{uid\}\/(\w+)\/\{/g)].map((m) => m[1]);
  ok(
    'the only literal collection block is counters',
    literals.length === 1 && literals[0] === 'counters',
    'found: ' + literals.join(', '),
  );
  ok(
    'and nothing in the code writes counters',
    !/collection: 'counters'/.test(syncSrc),
    'the code writes counters, which the rules guard specially',
  );
}

console.log('\n=== tenancy: one operator cannot read another ===');
{
  // This suite *evaluates* rule conditions but hardcodes them, so it catches the
  // code drifting away from the rules, not the rules drifting away from
  // themselves. These assertions cover that second direction — found by deleting
  // the profile block and watching this suite keep passing.
  ok(
    'the rules still declare a dedicated profile block',
    /match \/users\/\{uid\} \{/.test(rules),
    'deleting the profile block makes createdAt immutability unenforceable',
  );
  ok(
    'and that block keeps createdAt immutable',
    /request\.resource\.data\.createdAt == resource\.data\.createdAt/.test(rules),
  );
  ok(
    'the rules compare auth.uid to the path segment',
    /function isOwner\(uid\)[\s\S]*?request\.auth\.uid == uid/.test(rules),
  );
  ok(
    'every read under users/{uid} requires ownership',
    /match \/users\/\{uid\}\/\{collection\}\/\{document=\*\*\} \{\s*allow get, list: if isOwner\(uid\)/.test(rules),
  );
  ok(
    'a deny-by-default block remains',
    /match \/\{document=\*\*\} \{\s*allow read, write: if false;/.test(rules),
  );
  ok(
    'the deny-by-default block is declared after the owner blocks',
    rules.lastIndexOf('match /{document=**}') > rules.indexOf('match /users/{uid}/{collection}/{document=**}'),
  );
  ok('every write requires a signed-in user', /request\.auth != null/.test(rules));
}

console.log('\n' + pass + ' passed, ' + fail + ' failed');
if (fail > 0) {
  console.log('\n  A failure here means the rules and the code disagree.');
  console.log('  Deploying rules the code cannot satisfy produces a permission-denied');
  console.log('  that the app used to swallow, which is how this was found.');
}
process.exit(fail ? 1 : 0);