/**
 * Generates the NexWork desktop app icon.
 *
 * WHY A SCRIPT RATHER THAN A COMMITTED BINARY
 * The icon is flat two-tone geometry, which is exactly the kind of thing that
 * rots in version control: someone edits the SVG, forgets the .ico, and the
 * installer ships a stale Windows icon. Generating from the same coordinates as
 * `public/favicon.svg` keeps one source of truth.
 *
 * The mark: a sharp square holding an angular "N". Two grey posts joined by a
 * bright diagonal that reads as a link - "Nex". Everything is rectangles and
 * straight lines; there are no curves and no rounded corners anywhere, matching
 * the app's rectangular geometry.
 *
 * Writes a 512x512 PNG with no dependencies: PNG's format (signature, IHDR, IDAT
 * with zlib-deflated scanlines, IEND) is simple enough to emit directly, which
 * avoids adding an image library for one asset.
 *
 * Usage:  node scripts/make-icon.mjs
 */
import { deflateSync } from 'node:zlib';
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SIZE = 512;

/** CRC32, needed for every PNG chunk. */
const CRC_TABLE = (() => {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c;
  }
  return t;
})();

function crc32(buf) {
  let c = -1;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const typeAndData = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(typeAndData));
  return Buffer.concat([len, typeAndData, crc]);
}

// --- the artwork -------------------------------------------------------------
// Coordinates are in the same 0..512 space as favicon.svg.
const BG = [0x0b, 0x0b, 0x0c];
const POST = [0xa9, 0xae, 0xb6]; // the two upright posts
const LINK = [0xf2, 0xf2, 0xf4]; // the diagonal that joins them

/** Left post. */
const POST_L = [146, 150, 202, 362];
/** Right post. */
const POST_R = [310, 150, 366, 362];
/** The diagonal band, running top-left to bottom-right across both posts. */
const DIAGONAL = [
  [146, 150],
  [202, 150],
  [366, 362],
  [310, 362],
];

/** Sharp (square-cornered) rectangle as a polygon. */
function rectPoly([x0, y0, x1, y1]) {
  return [
    [x0, y0],
    [x1, y0],
    [x1, y1],
    [x0, y1],
  ];
}

const POST_L_POLY = rectPoly(POST_L);
const POST_R_POLY = rectPoly(POST_R);

/** Ray-casting point-in-polygon. Exact enough with supersampling below. */
function inPoly(px, py, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i][0];
    const yi = poly[i][1];
    const xj = poly[j][0];
    const yj = poly[j][1];
    const intersects = yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi;
    if (intersects) inside = !inside;
  }
  return inside;
}

/** Distance to the border of a sharp rectangle, for the hairline frame. */
function insetFrameCoverage(px, py, inset) {
  const lo = inset;
  const hi = SIZE - inset;
  return px >= lo && px <= hi && py >= lo && py <= hi;
}

// --- rasterise --------------------------------------------------------------
// 3x3 supersampling: the mark is all straight edges, so this gives clean
// anti-aliasing without any curve maths.
const SS = 3;
const raw = Buffer.alloc(SIZE * (SIZE * 4 + 1));
const FRAME_INSET = 26;
const FRAME_W = 3;
const FRAME = [0x2e, 0x2e, 0x33];

let o = 0;
for (let y = 0; y < SIZE; y++) {
  raw[o++] = 0; // filter: none
  for (let x = 0; x < SIZE; x++) {
    let linkHits = 0;
    let postHits = 0;
    let frameHits = 0;
    for (let sy = 0; sy < SS; sy++) {
      for (let sx = 0; sx < SS; sx++) {
        const px = x + (sx + 0.5) / SS;
        const py = y + (sy + 0.5) / SS;
        // The diagonal is painted first; the posts sit on top of it, so the
        // bright link is only visible where it spans between them.
        if (inPoly(px, py, DIAGONAL)) linkHits++;
        if (inPoly(px, py, POST_L_POLY) || inPoly(px, py, POST_R_POLY)) postHits++;
        if (insetFrameCoverage(px, py, FRAME_INSET)) frameHits++;
      }
    }
    const total = SS * SS;
    const linkA = linkHits / total;
    const postA = postHits / total;

    // Compose: BG -> posts -> link.
    let [r, g, b] = BG;
    if (postA > 0) {
      r = Math.round(r * (1 - postA) + POST[0] * postA);
      g = Math.round(g * (1 - postA) + POST[1] * postA);
      b = Math.round(b * (1 - postA) + POST[2] * postA);
    }
    if (linkA > 0) {
      r = Math.round(r * (1 - linkA) + LINK[0] * linkA);
      g = Math.round(g * (1 - linkA) + LINK[1] * linkA);
      b = Math.round(b * (1 - linkA) + LINK[2] * linkA);
    }

    // Hairline frame: the XOR of the region at FRAME_INSET and at
    // FRAME_INSET + FRAME_W traces a ring of exactly FRAME_W pixels.
    const cx = x + 0.5;
    const cy = y + 0.5;
    const inner = insetFrameCoverage(cx, cy, FRAME_INSET + FRAME_W);
    const outer = insetFrameCoverage(cx, cy, FRAME_INSET);
    if (outer !== inner) {
      r = FRAME[0];
      g = FRAME[1];
      b = FRAME[2];
    }

    raw[o++] = r;
    raw[o++] = g;
    raw[o++] = b;
    raw[o++] = 255;
  }
}

// --- assemble PNG -----------------------------------------------------------
const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(SIZE, 0);
ihdr.writeUInt32BE(SIZE, 4);
ihdr[8] = 8; // bit depth
ihdr[9] = 6; // colour type: RGBA
ihdr[10] = 0;
ihdr[11] = 0;
ihdr[12] = 0;

const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk('IHDR', ihdr),
  chunk('IDAT', deflateSync(raw, { level: 9 })),
  chunk('IEND', Buffer.alloc(0)),
]);

mkdirSync(join(ROOT, 'build'), { recursive: true });
const out = join(ROOT, 'build', 'icon.png');
writeFileSync(out, png);
console.log(`  wrote build/icon.png (${SIZE}x${SIZE}, ${png.length} bytes) - NexWork mark`);
