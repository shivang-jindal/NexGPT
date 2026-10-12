'use strict';

/**
 * Tests for per-account storage scoping.
 *
 * ## The defect these guard against
 *
 * `scopedKey(base)` returns the BASE key when no account is signed in. Both stores
 * resolved that key too early:
 *
 * - The project store built its initial state at MODULE IMPORT, before any account
 *   existed, so it read the shared unscoped bucket.
 * - The wholesaler store hydrated in an effect with empty dependencies, which runs on
 *   first paint - also before the account is known.
 *
 * Both then had persistence subscribers that resolve the key fresh on every write. So
 * a second operator signing in on the same machine loaded the first operator's data,
 * and the first edit persisted that over the second operator's real records. Data loss
 * on top of leakage.
 *
 * Run: node scripts/test-storage-scope.mjs
 */
import fs from 'node:fs';
import path from 'node:path';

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

// storageScope.ts is TypeScript and cannot be required directly. Rather than compiling
// it (a tsc round trip on every run), this suite asserts the source-level invariants
// the fix depends on, and models the scoping arithmetic directly.
const scopeSrc = fs.readFileSync(path.join(process.cwd(), 'src/shared/store/storageScope.ts'), 'utf8');

console.log('\n=== scoping arithmetic ===');

{
  // Models scopedKey exactly: uid present -> suffixed, absent -> base.
  const scopedKey = (base, uid) => (uid ? `${base}:u_${uid}` : base);

  ok('with an account the key is namespaced', scopedKey('workos::v1', 'abc') === 'workos::v1:u_abc');
  ok('without an account the key is the base', scopedKey('workos::v1', null) === 'workos::v1');
  ok('two accounts never share a bucket', scopedKey('b', 'a') !== scopedKey('b', 'z'));
}

console.log('\n=== the real scopedKey behaves that way ===');

{
  ok('scopedKey suffixes when a uid is set', /currentUid \? `\$\{base\}:u_\$\{currentUid\}` : base/.test(scopeSrc));
}

console.log('\n=== the project store no longer trusts its import-time state ===');

{
  const store = fs.readFileSync(path.join(process.cwd(), 'src/shared/store/useWorkOSStore.ts'), 'utf8');
  ok('the store exposes hydrate()', /hydrate: \(\) =>/.test(store));
  ok('hydrate re-reads through the scoped key', /hydrate: \(\) => \{\s*set\(withAliases\(initialStateFromPersisted\(\)\)\)/.test(store));
}

{
  const app = fs.readFileSync(path.join(process.cwd(), 'src/App.tsx'), 'utf8');
  const appCode = app.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

  ok('App re-hydrates the project store when the account becomes known', /useWorkOSStore\.getState\(\)\.hydrate\(\)/.test(appCode));
  ok('that re-hydration is keyed on the uid', /\}, \[uid\]\);/.test(appCode));
  ok('hydration is skipped while signed out', /if \(!uid\) return;/.test(appCode));
}

console.log('\n=== the wholesaler store hydrates per account ===');

{
  const store = fs.readFileSync(path.join(process.cwd(), 'src/store/workosStore.ts'), 'utf8');

  // The critical change: the effect must depend on the uid, not run once.
  ok('useWholesalerPersistence takes a uid', /export function useWholesalerPersistence\(uid\?: string \| null\)/.test(store));
  ok('it does nothing while signed out', /if \(!uid\) return;/.test(store));
  ok('its effect depends on the uid', /\}, \[uid\]\);\s*\}/.test(store));

  // The dead guard: `hadStored` was declared false and only assigned after the check,
  // so `if (!hadStored)` was always true.
  ok('the always-true guard is gone', !/let hadStored = false;[\s\S]{0,200}?if \(!hadStored\) adoptLegacyState/.test(store));
}

console.log('\n=== credentials are namespaced too ===');

{
  for (const [file, base] of [
    ['src/store/geminiKeyStore.ts', 'workos::gemini-keys::v1'],
    ['src/store/chatStore.ts', 'workos::chats::v1'],
  ]) {
    const src = fs.readFileSync(path.join(process.cwd(), file), 'utf8');
    ok(`${file} scopes its key`, /scopedKey\(/.test(src) && src.includes(base));
    ok(`${file} no longer stores under a fixed key`, !/STORAGE_KEY = 'workos::(gemini-keys|chats)::v1'/.test(src));
  }
}

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);