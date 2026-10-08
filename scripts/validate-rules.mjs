/**
 * Validate the Firebase rule files.
 *
 * Run: node scripts/validate-rules.mjs   (also wired into CI)
 *
 * These files are the authorisation boundary for every synced document, so they
 * are checked rather than trusted. Four properties, each of which has a specific
 * way of silently opening a hole:
 *
 * 1. `database.rules.json` must parse as strict JSON. Firebase rejects unknown
 *    keys, so an explanatory `"//"` comment in the file breaks deployment.
 * 2. The RTDB root must be read:false and write:false. RTDB rules CASCADE and do
 *    NOT filter: a permissive root grants the entire database, and no child rule
 *    can take it back. This is the single most dangerous mistake available.
 * 3. Every per-user rule must compare `auth.uid` against the `$uid` wildcard, so
 *    one operator cannot read another's data.
 * 4. `firestore.rules` must keep its version declaration, its deny-by-default
 *    block, and balanced braces.
 */
import { readFileSync } from 'node:fs';

const errors = [];
const notes = [];

function check(ok, message) {
  if (ok) notes.push(`ok   ${message}`);
  else errors.push(message);
}

/* ---- 1 & 2 & 3: Realtime Database --------------------------------------- */
let rtdb = null;
try {
  rtdb = JSON.parse(readFileSync('database.rules.json', 'utf8'));
  check(true, 'database.rules.json parses as strict JSON');
} catch (err) {
  check(false, `database.rules.json is not valid JSON: ${err.message}`);
}

if (rtdb) {
  const root = rtdb.rules || {};
  check(
    root['.read'] === false,
    'RTDB root .read must be false (rules cascade — a permissive root grants everything)',
  );
  check(
    root['.write'] === false,
    'RTDB root .write must be false (rules cascade — a permissive root grants everything)',
  );

  // Firebase rejects unknown keys in the rules object, and the error it gives
  // does not name the offending key. Only `rules` may appear at the top
  // level, and only `.read`, `.write`, `.validate` and `.indexOn` inside a
  // node. A `"//"` comment, which is legal JSON, is the common way to trip
  // this - so reject anything unexpected rather than letting it reach deploy.
  const topLevel = Object.keys(rtdb);
  topLevel.forEach((k) => check(k === 'rules', `database.rules.json top level holds only \`rules\` (found \`${k}\`)`));
  const uidRules = root.users && root.users.$uid;
  check(Boolean(uidRules), 'RTDB has a users/$uid block');
  if (uidRules) {
    for (const verb of ['.read', '.write']) {
      const value = String(uidRules[verb] || '');
      check(
        value.includes('auth.uid') && value.includes('$uid'),
        `RTDB users/$uid ${verb} compares auth.uid to $uid (got: ${value || 'missing'})`,
      );
      check(
        value.includes('auth != null'),
        `RTDB users/$uid ${verb} requires a signed-in user`,
      );
    }
  }
}

/* ---- 4: Firestore -------------------------------------------------------- */
let firestore = '';
try {
  firestore = readFileSync('firestore.rules', 'utf8');
  check(true, 'firestore.rules read');
} catch (err) {
  check(false, `firestore.rules unreadable: ${err.message}`);
}

if (firestore) {
  check(
    /rules_version\s*=\s*'2'/.test(firestore),
    'firestore.rules declares rules_version = 2',
  );
  check(
    /allow read, write: if false;/.test(firestore),
    'firestore.rules keeps a deny-by-default block',
  );
  check(
    /match \/\{document=\*\*\}/.test(firestore),
    'firestore.rules has the catch-all match block',
  );

  const opens = (firestore.match(/\{/g) || []).length;
  const closes = (firestore.match(/\}/g) || []).length;
  check(opens === closes, `firestore.rules braces balanced (${opens}/${closes})`);

  check(
    /match \/users\/\{uid\}/.test(firestore),
    'firestore.rules scopes documents under users/{uid}',
  );
  // The wildcard must require a collection segment.
  //
  // `**` matches ZERO or more segments, so `/users/{uid}/{document=**}` also
  // matches the profile document at `users/{uid}`. Firestore allows a write when
  // ANY matching rule allows it, so the wildcard's looser condition silently beat
  // the profile rule and made its `createdAt == resource.data.createdAt` check
  // decorative. Nothing caught it because the wildcard's shape was never asserted.
  check(
    /match \/users\/\{uid\}\/\{collection\}\/\{document=\*\*\}/.test(firestore),
    'firestore.rules wildcard requires a collection segment, so it cannot override the profile rule',
  );
  check(
    !/match \/users\/\{uid\}\/\{document=\*\*\}/.test(firestore),
    'firestore.rules has no single-segment wildcard (it would match users/{uid} itself)',
  );

  // The profile block is what makes `createdAt` immutable. The wildcard cannot
  // express that, and Firestore allows a write when ANY matching rule allows it,
  // so with this block deleted the guarantee silently disappears.
  //
  // `test-rules-vs-code` evaluates the rule conditions but hardcodes them, so it
  // catches the code drifting from the rules and not the rules drifting. Asserting
  // the shape here is what covers that direction.
  check(
    /match \/users\/\{uid\} \{/.test(firestore),
    'firestore.rules has a dedicated users/{uid} profile block',
  );
  check(
    /request\.resource\.data\.createdAt == resource\.data\.createdAt/.test(firestore),
    'firestore.rules keeps createdAt immutable on the profile',
  );
  check(
    /request\.resource\.data\.uid == uid/.test(firestore),
    'firestore.rules profile writes pin uid to the path segment',
  );
  check(
    /request\.auth\.uid == uid/.test(firestore),
    'firestore.rules isOwner compares request.auth.uid to the path segment',
  );
}

/* ---- report -------------------------------------------------------------- */
notes.forEach((n) => console.log('  ' + n));
if (errors.length) {
  console.log('');
  errors.forEach((e) => console.error(`  FAIL ${e}`));
  console.error(`\n${notes.length} passed, ${errors.length} failed`);
  process.exit(1);
}
console.log(`\n${notes.length} checks passed`);
