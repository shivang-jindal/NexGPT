/**
 * Post-build secret scan of `dist/`.
 *
 * `guard-env.mjs` checks what you *declared*. This checks what actually
 * *shipped* — the ground truth. The two disagree in ways that matter: a
 * dependency could inline a key, a stray `import.meta.env` read could bypass
 * the allowlist, or an env file could have been copied into `public/` and
 * then into `dist/` by the bundler.
 *
 * Runs as part of `npm run build` and fails it. A clean build is a build that
 * has been looked at.
 *
 * Usage:  node scripts/scan-dist-secrets.mjs
 * Exit 1 on finding, 0 when clean.
 */

import { readdirSync, readFileSync, statSync, existsSync } from 'node:fs';
import { join, dirname, extname, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DIST = join(ROOT, 'dist');

/** Text files worth scanning. Binary assets are handled by the filename check. */
const SCAN_EXT = new Set(['.js', '.mjs', '.cjs', '.css', '.html', '.json', '.map', '.txt', '.webmanifest']);

/** Filenames that must never appear in a shipped bundle, whatever they contain. */
const FORBIDDEN_NAMES = [/^\.env(\..*)?$/i, /\.env$/i, /^\.npmrc$/i, /^id_rsa$/i, /\.pem$/i, /\.p12$/i, /\.pfx$/i, /\.keystore$/i];

const PATTERNS = [
  { re: /-----BEGIN [A-Z ]*PRIVATE KEY-----/g, why: 'PEM private key' },
  // See the note in guard-env.mjs: keep the segments modest so a short but
  // genuine JWT is still caught.
  { re: /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{6,}/g, why: 'JWT' },
  { re: /sb_secret_[A-Za-z0-9_-]{10,}/g, why: 'Supabase secret key' },
  { re: /\bAKIA[0-9A-Z]{16}\b/g, why: 'AWS access key id' },
  { re: /\bAIza[0-9A-Za-z_-]{30,}/g, why: 'Google API key' },
  { re: /xox[baprs]-[A-Za-z0-9-]{10,}/g, why: 'Slack token' },
  { re: /\bgh[pousr]_[A-Za-z0-9]{30,}/g, why: 'GitHub token' },
];

/**
 * Values that legitimately appear in a frontend bundle and must not trip the
 * scan. Anything added here needs a reason.
 */
const ALLOWED_SUBSTRINGS = [];

if (!existsSync(DIST)) {
  console.error('  dist/ not found — run `npm run build` first.');
  process.exit(1);
}

const findings = [];
let filesScanned = 0;

function walk(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(full);
      continue;
    }
    const rel = relative(DIST, full).replace(/\\/g, '/');

    for (const pattern of FORBIDDEN_NAMES) {
      if (pattern.test(entry.name)) {
        findings.push({ rel, why: `forbidden filename (${pattern})`, sample: '' });
      }
    }

    if (!SCAN_EXT.has(extname(entry.name))) continue;
    if (statSync(full).size > 8 * 1024 * 1024) continue; // skip sourcemap-sized blobs

    let text;
    try {
      text = readFileSync(full, 'utf8');
    } catch {
      continue;
    }
    filesScanned++;

    for (const { re, why } of PATTERNS) {
      re.lastIndex = 0;
      const m = re.exec(text);
      if (!m) continue;
      const value = m[0];
      if (ALLOWED_SUBSTRINGS.some((a) => value.includes(a))) continue;
      // Deliberately report the file and the pattern, never the matched text.
      // A scanner that echoes what it found becomes a second place the secret
      // is written down — into CI logs, terminal scrollback, a pasted bug
      // report. The file path is enough to locate the problem.
      findings.push({
        rel,
        why,
        sample: `(redacted: ${value.length} chars at offset ${m.index})`,
      });
    }
  }
}

walk(DIST);

if (findings.length) {
  console.error('\n  BUILD BLOCKED — credential material found in dist/\n');
  for (const f of findings.slice(0, 10)) {
    console.error(`    x ${f.rel}: ${f.why}`);
    if (f.sample) console.error(`      ...${f.sample}...`);
  }
  if (findings.length > 10) console.error(`    … and ${findings.length - 10} more`);
  console.error('\n  Remove the value, or move the variable off the VITE_ prefix.\n');
  process.exit(1);
}

console.log(`  dist scan: clean (${filesScanned} text files inspected, no credential material)`);
