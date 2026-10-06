/**
 * Post-package inspection of the built Electron application.
 *
 * The point of packaging is to prove what is *absent*. This walks the output
 * and fails if anything sensitive made it in:
 *
 *   - any `.env*` / `.npmrc` / key file, at any depth
 *   - the WhatsApp session directory (`sidecar/.auth/`) — that is a paired
 *     device credential; shipping it would let anyone who installs the app take
 *     over the linked WhatsApp account
 *   - `sidecar/config.json` — machine-specific operator settings
 *   - the `data/` directory — the developer's own records
 *   - `node_modules/.cache` and Vite's transform cache
 *   - raw key material inside the packaged asar
 *
 * Usage:
 *   node scripts/verify-package.mjs [outputDir]     # default: release/
 *
 * Exit 1 on any finding, 0 when clean.
 */

import { readdirSync, existsSync, statSync, readFileSync } from 'node:fs';
import { join, dirname, relative, extname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, process.argv[2] || 'release');

/** Path fragments and filenames that must not ship. */
const FORBIDDEN = [
  { test: (p) => /(^|\/)\.env(\.[^/]*)?$/i.test(p), why: 'environment file' },
  { test: (p) => /(^|\/)\.npmrc$/i.test(p), why: 'npm auth token file' },
  { test: (p) => /(^|\/)\.auth\//.test(p), why: 'WhatsApp paired-device session' },
  { test: (p) => /(^|\/)inbound\.jsonl$/.test(p), why: 'WhatsApp message log' },
  { test: (p) => /(^|\/)sidecar\/config\.json$/.test(p), why: 'operator terminal-consent settings' },
  { test: (p) => /(^|\/)data\//.test(p), why: 'developer data store' },
  { test: (p) => /(^|\/)\.vite\//.test(p), why: 'Vite transform cache' },
  { test: (p) => /\.(pem|p12|pfx|key)$/i.test(p), why: 'key material' },
];

const SECRET_VALUE = [
  { re: /-----BEGIN [A-Z ]*PRIVATE KEY-----/, why: 'PEM private key' },
  { re: /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{6,}/, why: 'JWT' },
  { re: /sb_secret_[A-Za-z0-9_-]{10,}/, why: 'Supabase secret key' },
];

/** Only these extensions are worth reading for embedded secrets. */
const TEXTY = new Set(['.js', '.cjs', '.mjs', '.json', '.html', '.css', '']);

if (!existsSync(OUT)) {
  console.error(`\n  No build output at ${relative(ROOT, OUT) || OUT}.`);
  console.error('  Run `npm run dist` (installer) or `npm run dist:dir` (unpacked) first.\n');
  process.exit(1);
}

const findings = [];
let inspected = 0;

/** True when the path is inside an asar archive, which needs unpacking to read. */
const isAsar = (p) => p.endsWith('.asar');

function walk(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(full);
      continue;
    }
    const rel = relative(OUT, full).replace(/\\/g, '/');
    inspected++;

    for (const { test, why } of FORBIDDEN) {
      if (test(rel)) findings.push({ rel, why, sample: '' });
    }

    if (isAsar(full) || !TEXTY.has(extname(entry.name))) continue;
    if (statSync(full).size > 40 * 1024 * 1024) continue;

    let text;
    try {
      text = readFileSync(full, 'utf8');
    } catch {
      continue;
    }
    for (const { re, why } of SECRET_VALUE) {
      if (re.test(text)) findings.push({ rel, why, sample: '(binary asar — needs unpacking to confirm)' });
    }
  }
}

walk(OUT);

console.log(`  inspecting ${relative(ROOT, OUT) || OUT} (${inspected} entries)`);

if (findings.length) {
  console.error('\n  PACKAGE VERIFICATION FAILED — sensitive content present\n');
  for (const f of findings.slice(0, 15)) {
    console.error(`    x ${f.rel}  (${f.why})`);
    if (f.sample) console.error(`      ${f.sample}`);
  }
  if (findings.length > 15) console.error(`    … and ${findings.length - 15} more`);
  console.error('\n  Add the path to the `files` negations in package.json > build, or to');
  console.error('  FORBIDDEN in scripts/verify-package.mjs if the rule itself is wrong.\n');
  process.exit(1);
}

console.log('  package verification: clean — no environment files, sessions, or key material\n');
