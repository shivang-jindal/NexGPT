/**
 * Tests the metadata/secret split for the AI key pool.
 *
 * Run: node scripts/test-secret-split.mjs
 *
 * ## Why this needs testing
 *
 * The pool used to be written to localStorage in full, secrets included. It now
 * writes metadata there and the `apiKey` to the OS keychain.
 *
 * The property that matters is one-directional and easy to state: no secret may
 * appear in the localStorage half. A regression that put it back would be invisible
 * - the app would keep working perfectly, just with plaintext keys on disk again,
 * which is precisely the bug this change exists to remove.
 *
 * The split functions are pure, so they are compiled with the project's own
 * TypeScript and exercised directly. No Electron, no keychain, no browser.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, existsSync, writeFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const SOURCE = 'src/shared/services/secretStore.ts';
if (!existsSync(SOURCE)) {
  console.error('  ABORT: ' + SOURCE + ' not found');
  process.exit(1);
}

const outDir = mkdtempSync(join(tmpdir(), 'nexgpt-secrets-'));
const tscBin = join(process.cwd(), 'node_modules', 'typescript', 'bin', 'tsc');

/*
 * secretStore.ts reaches GeminiKey through the `@/*` alias, which a bare
 * `tsc file.ts` cannot resolve - it has no tsconfig to read - and it failed with
 * TS2307. The fix is a tsconfig that extends tsconfig.app.json, so the alias
 * resolves exactly as it does in the build, rather than editing the source to
 * suit the test.
 */
// Written into the repo root, not the temp directory: typeRoots resolve relative
// to the config, so a config in %TEMP% cannot see the repo node_modules.
const tsconfigPath = join(process.cwd(), 'tsconfig.secretstore-test.json');
writeFileSync(
  tsconfigPath,
  JSON.stringify(
    {
      extends: './tsconfig.app.json',
      compilerOptions: {
        noEmit: false,
        emitDeclarationOnly: false,
        declaration: false,
        composite: false,
        incremental: false,
        // Inherited from tsconfig.app.json and incompatible with emitting JS.
        allowImportingTsExtensions: false,
        outDir,
        module: 'esnext',
        moduleResolution: 'bundler',
        types: ['vite/client'],
      },
      // `files` is additive to `include`, not a restriction: tsconfig.app.json
      // already includes all of src, so naming a file added to it rather than
      // narrowing it, and the whole tree was compiled.
      include: [],
      files: [SOURCE],
    },
    null,
    2,
  ),
  'utf8',
);

/** Removes the temporary config, so a crash cannot leave one behind. */
const cleanupTsconfig = () => rmSync(tsconfigPath, { force: true });

try {
  execFileSync(process.execPath, [tscBin, '--project', tsconfigPath], {
    stdio: 'pipe',
    cwd: process.cwd(),
    encoding: 'utf8',
  });
} catch (err) {
  const e = err;
  console.error('  ABORT: tsc failed');
  console.error(((e.stdout || '') + (e.stderr || '') || e.message || '').trim());
  cleanupTsconfig();
  rmSync(outDir, { recursive: true, force: true });
  process.exit(1);
}

/** Finds a file by name anywhere under a directory. */
function findEmitted(dir, name) {
  if (!existsSync(dir)) return null;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      const hit = findEmitted(full, name);
      if (hit) return hit;
    } else if (entry.name === name) {
      return full;
    }
  }
  return null;
}

// Located rather than assumed. tsc infers rootDir from the program, so the
// emitted path moves depending on what else got pulled in - and this test failed
// twice on 'expected output at ...' before it stopped guessing.
const compiled = findEmitted(outDir, 'secretStore.js');
if (!compiled) {
  console.error('  ABORT: secretStore.js was not emitted under ' + outDir);
  cleanupTsconfig();
  rmSync(outDir, { recursive: true, force: true });
  process.exit(1);
}
console.log('  compiled: ' + compiled.replace(outDir, '<out>'));

const { splitKeys, mergeKeys, usingKeychain } = await import(pathToFileURL(compiled).href);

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

const SECRET = 'AIzaSyREAL-LOOKING-KEY-abc123';
const SECRET2 = 'sk-proj-SECOND-KEY-xyz789';

const pool = [
  { id: 'k1', label: 'Primary', apiKey: SECRET, provider: 'gemini', exhausted: false, calls: 4 },
  { id: 'k2', label: 'Backup', apiKey: SECRET2, provider: 'openai', exhausted: true, calls: 0 },
];

/* -------------------------------------------------------------------------- */
console.log('\n=== the split removes secrets from the localStorage half ===');

{
  const { metadata, entries } = splitKeys(pool);
  const json = JSON.stringify(metadata);

  ok('no apiKey field survives in the metadata', !json.includes('apiKey'));
  ok('the secret value is absent from the metadata', !json.includes(SECRET));
  ok('the second secret is absent too', !json.includes(SECRET2));

  ok('both keys are still listed', metadata.length === 2, String(metadata.length));
  ok('labels survive', metadata[0].label === 'Primary' && metadata[1].label === 'Backup');
  ok('ids survive', metadata[0].id === 'k1' && metadata[1].id === 'k1'.replace('k1', 'k2'));
  ok('providers survive', metadata[0].provider === 'gemini' && metadata[1].provider === 'openai');
  ok('usage counters survive', metadata[0].calls === 4 && metadata[1].exhausted === true);

  ok('both secrets land in the secret half', Object.keys(entries).length === 2);
  ok('keyed by id', entries.k1 === SECRET && entries.k2 === SECRET2);
}

console.log('\n=== a round trip is lossless ===');
{
  const { metadata, entries } = splitKeys(pool);
  const back = mergeKeys(metadata, entries);
  ok('key count is preserved', back.length === pool.length);
  ok('secrets reattach by id', back[0].apiKey === SECRET && back[1].apiKey === SECRET2);
  ok(
    'every non-secret field is unchanged',
    pool.every((k, i) => {
      const { apiKey: _a, ...rest } = back[i];
      const { apiKey: _b, ...orig } = k;
      return JSON.stringify(rest) === JSON.stringify(orig);
    }),
  );
}

console.log('\n=== a missing secret is visible, not silently dropped ===');
{
  // A record whose blob will not decrypt must still render, so the operator can
  // see it and re-enter it. Dropping it would shrink the pool with no explanation.
  const { metadata, entries } = splitKeys(pool);
  const partial = mergeKeys(metadata, { k1: SECRET });
  ok('the key with a secret is intact', partial[0].apiKey === SECRET);
  ok('the key without one is kept', partial.length === 2);
  ok('and reports an empty secret', partial[1].apiKey === '');
  ok('so the UI can mark it as needing re-entry', typeof partial[1].apiKey === 'string');
}

console.log('\n=== edge cases ===');
{
  ok('an empty pool splits cleanly', JSON.stringify(splitKeys([]).metadata) === '[]');
  ok('an empty pool has no secrets', Object.keys(splitKeys([]).entries).length === 0);

  // A key with no secret at all: nothing to store, but the record must survive.
  const noSecret = [{ id: 'k3', label: 'Empty', apiKey: '', provider: 'gemini' }];
  const s = splitKeys(noSecret);
  ok('a key with an empty secret is still listed', s.metadata.length === 1);
  ok('an empty secret is not stored', Object.keys(s.entries).length === 0);
}

console.log('\n=== the bridge reports honestly outside Electron ===');
{
  // No `window.workosDesktop` here, so this must be false rather than throwing or
  // optimistically true. The store keys its fallback off this.
  ok('usingKeychain() is false outside the desktop shell', usingKeychain() === false);
}

console.log('\n' + pass + ' passed, ' + fail + ' failed');
if (fail > 0) {
  console.log('\n  A failure here means a secret could reach localStorage, or a key');
  console.log('  could vanish silently. Both are worse than the original problem.');
}

// Assert the temporary config is gone AFTER removing it. Checking first asserted
// the file was absent while it was still on disk, so the suite failed on its own
// last line after 22 passing assertions - a false alarm caused by the assertion,
// not by the code under test.
cleanupTsconfig();
if (existsSync(tsconfigPath)) {
  console.log('  FAIL  the temporary tsconfig survived cleanup');
  fail++;
}
rmSync(outDir, { recursive: true, force: true });
process.exit(fail ? 1 : 0);