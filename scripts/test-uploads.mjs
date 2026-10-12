'use strict';
/**
 * Tests for the screenshot naming and validation rules.
 *
 * Run: node scripts/test-uploads.mjs
 *
 * These cover the cases that are easy to get subtly wrong and expensive to
 * discover later: unicode names, path traversal attempts, forged extensions,
 * sequence collisions and clock boundaries.
 */
import { createRequire } from 'node:module';
import { mkdtempSync, rmSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const require = createRequire(import.meta.url);
const U = require('../sidecar/uploads.cjs');

let pass = 0;
let fail = 0;
const failures = [];

function check(name, fn) {
  try {
    fn();
    pass++;
    console.log(`  ok    ${name}`);
  } catch (err) {
    fail++;
    failures.push(`${name}: ${err.message}`);
    console.log(`  FAIL  ${name}\n          ${err.message}`);
  }
}
function eq(actual, expected, msg) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) throw new Error(`${msg || ''} expected ${e}, got ${a}`);
}
function throws(fn, msg) {
  try {
    fn();
  } catch {
    return;
  }
  throw new Error(msg || 'expected a throw, got none');
}

const UID = '5f3a9c21e7b4d8a6f0c1234abcd5678';
const DATE = new Date(Date.UTC(2026, 9, 7, 14, 30, 52));

console.log('\n=== filename format ===');

check('produces the documented shape', () => {
  eq(
    U.buildScreenshotName({ uid: UID, given: 'shivang', family: 'jindal', date: DATE, seq: 1, ext: 'png' }),
    '5f3a9c21e7_shivang_jindal_20261007_143052_001.png',
  );
});

check('uses UTC, not local time', () => {
  // 23:30 UTC on the 6th is 05:30 on the 7th in IST (+05:30). A local-time
  // implementation would stamp a different DAY here.
  const late = new Date(Date.UTC(2026, 9, 6, 23, 30, 0));
  eq(
    U.buildScreenshotName({ uid: UID, given: 'a', family: 'b', date: late, seq: 1, ext: 'jpg' }),
    '5f3a9c21e7_a_b_20261006_233000_001.jpg',
  );
});

check('pads single-digit month, day and time fields', () => {
  const early = new Date(Date.UTC(2026, 0, 2, 3, 4, 5));
  eq(
    U.buildScreenshotName({ uid: UID, given: 'x', family: 'y', date: early, seq: 9, ext: 'webp' }),
    '5f3a9c21e7_x_y_20260102_030405_009.webp',
  );
});

check('increments zero-padded to three digits', () => {
  eq(
    U.buildScreenshotName({ uid: UID, given: 'a', date: DATE, seq: 42, ext: 'png' }).endsWith('_042.png'),
    true,
  );
  eq(
    U.buildScreenshotName({ uid: UID, given: 'a', date: DATE, seq: 999, ext: 'png' }).endsWith('_999.png'),
    true,
  );
});

console.log('\n=== the name segment is optional, never empty ===');

check('omits the name when Google supplies none', () => {
  eq(
    U.buildScreenshotName({ uid: UID, date: DATE, seq: 1, ext: 'png' }),
    '5f3a9c21e7_20261007_143052_001.png',
  );
});

check('does not emit a doubled underscore when only a surname exists', () => {
  const name = U.buildScreenshotName({ uid: UID, family: 'jindal', date: DATE, seq: 1, ext: 'png' });
  eq(name.includes('__'), false, 'no empty segment:');
  eq(name, '5f3a9c21e7_jindal_20261007_143052_001.png');
});

check('drops a name that slugifies to nothing', () => {
  eq(U.slug('🎉🎉'), '');
  eq(U.slug('   '), '');
  eq(U.slug('---'), '');
});

console.log('\n=== hostile input ===');

check('strips path separators from the name', () => {
  const name = U.buildScreenshotName({
    uid: UID,
    given: '../../etc',
    family: 'passwd',
    date: DATE,
    seq: 1,
    ext: 'png',
  });
  eq(name.includes('/'), false, 'no forward slash:');
  eq(name.includes('..'), false, 'no parent traversal:');
  eq(name.includes('\\'), false, 'no backslash:');
});

check('flattens unicode and keeps the base letter', () => {
  eq(U.slug('Jos\u00e9'), 'jose');
  eq(U.slug('\u00c5ngstr\u00f6m'), 'angstrom');
  eq(U.slug('\u65e5\u672c\u8a9e'), '');
});

check('caps a long name so the path stays short', () => {
  const long = 'a'.repeat(200);
  const slug = U.slug(long, 20);
  eq(slug.length <= 20, true, 'slug length:');
});

check('refuses a uid containing traversal characters', () => {
  throws(() => U.buildScreenshotName({ uid: '../../evil', date: DATE, seq: 1, ext: 'png' }));
  throws(() => U.buildScreenshotName({ uid: 'a/b', date: DATE, seq: 1, ext: 'png' }));
  throws(() => U.buildScreenshotName({ uid: '', date: DATE, seq: 1, ext: 'png' }));
});

check('refuses an extension outside the allow-list', () => {
  // The client must not be able to choose its own extension.
  throws(() => U.buildScreenshotName({ uid: UID, date: DATE, seq: 1, ext: 'exe' }));
  throws(() => U.buildScreenshotName({ uid: UID, date: DATE, seq: 1, ext: 'html' }));
  throws(() => U.buildScreenshotName({ uid: UID, date: DATE, seq: 1, ext: '../png' }));
});

check('refuses a nonsense sequence', () => {
  throws(() => U.buildScreenshotName({ uid: UID, date: DATE, seq: 0, ext: 'png' }));
  throws(() => U.buildScreenshotName({ uid: UID, date: DATE, seq: -1, ext: 'png' }));
  throws(() => U.buildScreenshotName({ uid: UID, date: DATE, seq: 1000, ext: 'png' }));
  throws(() => U.buildScreenshotName({ uid: UID, date: DATE, seq: 1.5, ext: 'png' }));
  throws(() => U.buildScreenshotName({ uid: UID, date: DATE, seq: '1', ext: 'png' }));
});

console.log('\n=== extension sniffing (the client is not trusted) ===');

const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]);
const jpg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0]);
const gif = Buffer.from([0x47, 0x49, 0x46, 0x38, 0x39, 0x61]);
const webp = Buffer.concat([
  Buffer.from('RIFF', 'ascii'),
  Buffer.from([0x1a, 0, 0, 0]),
  Buffer.from('WEBP', 'ascii'),
  Buffer.from('VP8 ', 'ascii'),
]);

check('identifies png, jpeg, gif and webp', () => {
  eq(U.sniffExtension(png), 'png');
  eq(U.sniffExtension(jpg), 'jpg');
  eq(U.sniffExtension(gif), 'gif');
  eq(U.sniffExtension(webp), 'webp');
});

check('rejects a non-image renamed to look like one', () => {
  const fake = Buffer.from('MZ\u0000\u0000 this is a windows executable');
  eq(U.sniffExtension(fake), null);
});

check('rejects an empty or truncated buffer', () => {
  eq(U.sniffExtension(Buffer.alloc(0)), null);
  eq(U.sniffExtension(Buffer.from([0x89])), null);
  eq(U.sniffExtension(Buffer.from([0xff, 0xd8])), null);
});

check('will not be fooled by an ELF header', () => {
  eq(U.sniffExtension(Buffer.from([0x7f, 0x45, 0x4c, 0x46, 0, 0, 0, 0])), null);
});

console.log('\n=== sequence counter ===');

const dir = mkdtempSync(join(tmpdir(), 'nexgpt-seq-'));

/**
 * Async-aware assertion.
 *
 * `check` is synchronous, so passing an async arrow to it meant the returned promise
 * was never awaited: a rejection became a rejection rather than a synchronous throw,
 * so all five of those checks printed `ok` unconditionally. The real assertions then
 * ran as bare top-level `eq(...)` calls, so a regression threw at module scope, printed
 * no FAIL line, and killed the rest of the file.
 *
 * This awaits the body, so a failing assertion is reported and counted like any other.
 */
async function checkAsync(name, fn) {
  try {
    await fn();
    pass++;
    console.log(`  ok    ${name}`);
  } catch (err) {
    fail++;
    failures.push(`${name}: ${err.message}`);
    console.log(`  FAIL  ${name}\n          ${err.message}`);
  }
}

await checkAsync('hands out 1, 2, 3 with no repeats', async () => {
  const seen = [];
  for (let i = 0; i < 5; i++) seen.push(await U.nextSequence(dir, UID));
  eq(seen, [1, 2, 3, 4, 5], 'sequence:');
});

await checkAsync('concurrent reservations never collide', async () => {
  const dir2 = mkdtempSync(join(tmpdir(), 'nexgpt-seq2-'));
  try {
    const parallel = await Promise.all(Array.from({ length: 25 }, () => U.nextSequence(dir2, UID)));
    eq(new Set(parallel).size, 25, '25 concurrent calls produced 25 distinct values:');
    const other = await U.nextSequence(dir2, 'aDifferentOperatorUid');
    eq(other, 1, 'a second uid starts fresh:');
  } finally {
    rmSync(dir2, { recursive: true, force: true });
  }
});

await checkAsync('a corrupt counter file resets rather than failing the upload', async () => {
  const dir3 = mkdtempSync(join(tmpdir(), 'nexgpt-seq3-'));
  try {
    const { writeFileSync } = await import('node:fs');
    writeFileSync(join(dir3, `${U.slug(UID, 64)}.seq.json`), '{ this is not json');
    eq(await U.nextSequence(dir3, UID), 1, 'recovered from corruption:');
  } finally {
    rmSync(dir3, { recursive: true, force: true });
  }
});

await checkAsync('peek does not consume a value', async () => {
  const dir4 = mkdtempSync(join(tmpdir(), 'nexgpt-seq4-'));
  try {
    await U.nextSequence(dir4, UID);
    await U.nextSequence(dir4, UID);
    eq(await U.peekSequence(dir4, UID), 2, 'peek:');
    eq(await U.nextSequence(dir4, UID), 3, 'peek must not have consumed:');
  } finally {
    rmSync(dir4, { recursive: true, force: true });
  }
});

rmSync(dir, { recursive: true, force: true });

console.log('\n=== async counter assertions ===');
{
  const d = mkdtempSync(join(tmpdir(), 'nexgpt-async-'));
  const values = await Promise.all(Array.from({ length: 50 }, () => U.nextSequence(d, UID)));
  const uniq = new Set(values).size;
  if (uniq === 50) {
    console.log('  ok    50 concurrent calls produced 50 distinct sequence numbers');
    pass++;
  } else {
    console.log(`  FAIL  50 concurrent calls produced only ${uniq} distinct values`);
    fail++;
  }
  const sorted = [...values].sort((a, b) => a - b);
  const contiguous = sorted.every((v, i) => v === i + 1);
  if (contiguous) {
    console.log('  ok    sequence is contiguous 1..50 with no gaps');
    pass++;
  } else {
    console.log(`  FAIL  sequence has gaps: ${sorted.join(',')}`);
    fail++;
  }
  rmSync(d, { recursive: true, force: true });
}

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) {
  console.log('\nfailures:');
  failures.forEach((f) => console.log(`  - ${f}`));
  process.exit(1);
}
