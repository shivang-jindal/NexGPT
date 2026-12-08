'use strict';

/**
 * Screenshot storage: naming, validation and sequencing.
 *
 * NAMING AUTHORITY LIVES HERE, NOT IN THE RENDERER
 * The filename is derived server-side from the authenticated uid, the Google
 * profile name and a server-owned counter. The client uploads bytes and receives
 * the name it was given. If the client computed the name it could choose its own
 * extension, its own sequence number and its own path - so the filename would be
 * attacker-controlled data on disk.
 *
 * FORMAT
 *   <uid10>_<given>_<family>_<YYYYMMDD>_<HHMMSS>_<seq3>.<ext>
 *   5f3a9c21e7_shivang_jindal_20261007_143052_001.png
 *   |         | |              |          |     |
 *   uid       | name (slug)    UTC stamp  seq  extension from CONTENT
 *   (stable)  decorative      never local time     sniffing, never the client
 *
 * WHY THE UID COMES FIRST
 * A display name is not a key. Google display names are mutable, may be shared
 * between people, and may contain spaces, accents, emoji or RTL script. If the
 * name led, a rename would invalidate every stored reference and two operators
 * named alike would collide. With the uid first, uniqueness and stability come
 * from something that never changes and the name stays decorative.
 */

const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');

/* -------------------------------------------------------------------------- */
/* Extension from content                                                      */
/* -------------------------------------------------------------------------- */

/**
 * Maps a file's leading bytes to a permitted extension.
 *
 * The client's `Content-Type` and `file.name` are both attacker-controlled: a
 * file called `invoice.exe` can be uploaded with `Content-Type: image/png`. The
 * only trustworthy signal is the magic number, so that is what is used.
 */
const SIGNATURES = [
  { ext: 'png', test: (b) => b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 },
  { ext: 'jpg', test: (b) => b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  {
    ext: 'webp',
    test: (b) =>
      b.length > 12 &&
      b.toString('ascii', 0, 4) === 'RIFF' &&
      b.toString('ascii', 8, 12) === 'WEBP',
  },
  { ext: 'gif', test: (b) => b.length > 4 && b.toString('ascii', 0, 4) === 'GIF8' },
];

/** @returns {string|null} permitted extension, or null when unrecognised. */
function sniffExtension(buf) {
  for (const sig of SIGNATURES) {
    try {
      if (sig.test(buf)) return sig.ext;
    } catch {
      /* a truncated buffer simply does not match */
    }
  }
  return null;
}

/* -------------------------------------------------------------------------- */
/* Slugging                                                                    */
/* -------------------------------------------------------------------------- */

/**
 * Reduces arbitrary profile text to a filesystem-safe ASCII token.
 *
 * Unicode is decomposed first so an accented letter becomes its base letter
 * ("Jindal" and "Jindal" share a filename rather than diverging), then
 * anything outside [a-z0-9] becomes a separator. Capped so a long name cannot
 * push the total path length toward Windows' limits.
 */
function slug(input, max = 20) {
  if (typeof input !== 'string') return '';
  const folded = input
    .normalize('NFKD')
    // strip combining marks left behind by NFKD
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, max)
    .replace(/_+$/g, '');
  return folded;
}

/* -------------------------------------------------------------------------- */
/* Filename                                                                    */
/* -------------------------------------------------------------------------- */

const UID_RE = /^[A-Za-z0-9_-]{6,128}$/;

/**
 * Builds the storage filename.
 *
 * Pure: no clock, no filesystem. `date` and `seq` are passed in, which is what
 * makes this exhaustively testable.
 *
 * @param {object} p
 * @param {string} p.uid        authenticated Firebase uid
 * @param {string} [p.given]    profile given name
 * @param {string} [p.family]   profile family name
 * @param {Date}   p.date       instant to stamp (rendered in UTC)
 * @param {number} p.seq        per-user sequence, 1-based
 * @param {string} p.ext        already-sniffed extension
 * @returns {string}
 */
function buildScreenshotName({ uid, given = '', family = '', date, seq, ext }) {
  if (typeof uid !== 'string' || !UID_RE.test(uid)) {
    // Not the user's fault, and never echoed back with detail - just refused.
    throw new Error('A valid uid is required to name a screenshot.');
  }
  if (!Number.isInteger(seq) || seq < 1 || seq > 999) {
    throw new Error('Sequence must be an integer from 1 to 999.');
  }
  if (!SIGNATURES.some((s) => s.ext === ext)) {
    throw new Error('Unsupported image type.');
  }

  const pad = (n, w) => String(n).padStart(w, '0');
  const stamp =
    pad(date.getUTCFullYear(), 4) +
    pad(date.getUTCMonth() + 1, 2) +
    pad(date.getUTCDate(), 2) +
    '_' +
    pad(date.getUTCHours(), 2) +
    pad(date.getUTCMinutes(), 2) +
    pad(date.getUTCSeconds(), 2);

  const parts = [uid.slice(0, 10)];
  // The name is decoration. When Google supplies nothing usable, the segment is
  // omitted rather than left as an empty token, so the name never reads
  // "uid__stamp_001".
  const person = [slug(given), slug(family)].filter(Boolean).join('_');
  if (person) parts.push(person);
  parts.push(stamp, pad(seq, 3));

  return `${parts.join('_')}.${ext}`;
}

/* -------------------------------------------------------------------------- */
/* Per-user sequence                                                           */
/* -------------------------------------------------------------------------- */

/**
 * Serialises counter increments.
 *
 * A read-then-write without a lock lets two concurrent uploads both read n=4
 * and both write 5, producing two files named `..._005.png`. Chaining every
 * operation onto one promise makes the increment effectively atomic within this
 * process, which is sufficient for the single-operator model.
 */
let chain = Promise.resolve();

/**
 * Replace the counter file even when the host rejects an atomic replacement
 * rename (seen on some Windows sandboxed filesystems). The fallback still
 * writes the complete JSON value before removing the temporary file, and it
 * preserves the original rename error if both paths fail.
 */
async function replaceCounterFile(tmp, file) {
  try {
    await fsp.rename(tmp, file);
    return;
  } catch (renameError) {
    // A failed temp-file removal is not a failed counter write. Only the copy
    // determines success; ignoring an rm failure avoids a false error after the
    // sequence number has already been committed.
    try {
      await fsp.copyFile(tmp, file);
    } catch {
      throw renameError;
    }
    await fsp.rm(tmp, { force: true }).catch(() => undefined);
  }
}

/**
 * Reserves the next sequence number for a uid.
 *
 * @param {string} dir   directory to keep counters in
 * @param {string} uid
 * @returns {Promise<number>}
 */
function nextSequence(dir, uid) {
  const run = chain.then(async () => {
    await fsp.mkdir(dir, { recursive: true });
    const file = path.join(dir, `${slug(uid, 64) || 'unknown'}.seq.json`);
    let current = 0;
    try {
      const parsed = JSON.parse(await fsp.readFile(file, 'utf8'));
      if (Number.isInteger(parsed.n) && parsed.n >= 0) current = parsed.n;
    } catch {
      /* absent or corrupt: start from zero rather than failing the upload */
    }
    const next = current + 1;
    // Write-then-rename so a crash mid-write cannot leave a truncated counter.
    const tmp = `${file}.tmp`;
    await fsp.writeFile(tmp, JSON.stringify({ n: next }), 'utf8');
    await replaceCounterFile(tmp, file);
    return next;
  });
  // Keep the chain alive even if one call rejects.
  chain = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

/** Reads a uid's current counter without consuming a value. */
async function peekSequence(dir, uid) {
  try {
    const parsed = JSON.parse(
      await fsp.readFile(path.join(dir, `${slug(uid, 64) || 'unknown'}.seq.json`), 'utf8'),
    );
    return Number.isInteger(parsed.n) ? parsed.n : 0;
  } catch {
    return 0;
  }
}

module.exports = {
  buildScreenshotName,
  sniffExtension,
  slug,
  nextSequence,
  peekSequence,
  SIGNATURES,
  UID_RE,
};
