/**
 * Build-time environment guard.
 *
 * THE MISTAKE THIS EXISTS TO PREVENT
 * Anything prefixed `VITE_` is inlined into the JavaScript bundle as a string
 * literal. A service-role key in a `VITE_` variable is therefore not "a
 * config mistake" — it is a published credential, readable by anyone who opens
 * devtools, and it bypasses Row Level Security. There is no rotation ritual
 * that makes shipping it acceptable.
 *
 * So rather than documenting the rule and hoping, this runs as part of
 * `npm run build` and fails the build. It is cheap, deterministic, and turns a
 * silent catastrophe into a loud error.
 *
 * It checks two things:
 *   1. Variable NAMES that look secret-like are refused in a `VITE_` namespace.
 *   2. Variable VALUES that look like real key material are refused, whatever
 *      the name — a key pasted into a innocuously-named variable is still a
 *      leak.
 *
 * Usage:
 *   node scripts/guard-env.mjs            # check the active Vite mode
 *   node scripts/guard-env.mjs production
 *
 * Exit code 1 on violation, 0 when clean.
 */

import { readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const mode = process.argv[2] || process.env.NODE_ENV || 'development';

/* ------------------------------------------------------------------ */
/* Known-public configuration.                                         */
/*                                                                     */
/* These are safe in the browser BECAUSE Row Level Security is the      */
/* authorisation boundary. The Supabase publishable key is designed to   */
/* be public; a publishable key with RLS disabled is a breach, which is */
/* why the schema has policies to write before it is used.              */
/* ------------------------------------------------------------------ */
const ALLOWED_PUBLIC = new Set([
  'VITE_SUPABASE_URL',
  'VITE_SUPABASE_PUBLISHABLE_KEY',
  'VITE_SUPABASE_ANON_KEY',
  'VITE_SUPABASE_ENABLE_PROBE',
  'VITE_BACKEND_URL',
  // Firebase web config. Public by design: these identify the project and
  // are published in every client app. Firestore/RTDB access is authorised
  // by Security Rules, not by these values. The Firebase *Admin* SDK and any
  // service-account JSON must never appear in a VITE_ variable.
  'VITE_FIREBASE_API_KEY',
  'VITE_FIREBASE_AUTH_DOMAIN',
  'VITE_FIREBASE_PROJECT_ID',
  'VITE_FIREBASE_STORAGE_BUCKET',
  'VITE_FIREBASE_MESSAGING_SENDER_ID',
  'VITE_FIREBASE_APP_ID',
  'VITE_FIREBASE_DATABASE_URL',
]);

/**
 * Name fragments that must never appear in a client-exposed variable.
 *
 * `VITE_SUPABASE_PUBLISHABLE_KEY` contains "KEY" and is legitimate, so a
 * blanket /KEY/ rule would be useless. These are the fragments that indicate a
 * *server-side* credential specifically.
 */
const SECRET_NAME_PATTERNS = [
  { re: /SECRET/i, why: 'a secret' },
  { re: /SERVICE[_-]?ROLE/i, why: 'the Supabase service-role key, which bypasses RLS' },
  { re: /PRIVATE[_-]?KEY/i, why: 'a private key' },
  { re: /PASSWORD|PASSWD/i, why: 'a password' },
  { re: /PASSPHRASE/i, why: 'a passphrase' },
  { re: /CREDENTIAL/i, why: 'a credential' },
  { re: /ADMIN/i, why: 'an admin credential' },
  { re: /ACCESS[_-]?KEY/i, why: 'an access key (Cloudflare R2, AWS, …)' },
  { re: /API[_-]?KEY/i, why: 'an API key' },
  { re: /TOKEN/i, why: 'a token' },
  { re: /AUTH[_-]?KEY/i, why: 'an auth key' },
  // Added after a review found the AI providers this app actually talks to were not
  // covered by the value patterns below. These names are the other half of the same
  // gap: a variable called VITE_ANTHROPIC_KEY or VITE_OPENAI_TOKEN reads as harmless
  // next to VITE_FIREBASE_API_KEY, which IS legitimate.
  { re: /ANTHROPIC/i, why: 'an Anthropic credential' },
  { re: /OPENAI/i, why: 'an OpenAI credential' },
  { re: /OPENROUTER/i, why: 'an OpenRouter credential' },
  { re: /\bSK[-_](OR|ANT)?/i, why: 'an AI provider key' },
  { re: /COOKIE/i, why: 'a session cookie' },
  { re: /SESSION[_-]?(ID|KEY|TOKEN)/i, why: 'a session credential' },
  { re: /LICENCE[_-]?KEY|LICENSE[_-]?KEY/i, why: 'a licence key' },
  { re: /\bCERT(IFICATE)?[_-]?(KEY|PASS)/i, why: 'a certificate credential' },
];

/** Value shapes that indicate real key material rather than ordinary config. */
const SECRET_VALUE_PATTERNS = [
  { re: /-----BEGIN [A-Z ]*PRIVATE KEY-----/, why: 'a PEM private key block' },
  // Three dot-separated base64url segments beginning `eyJ` (base64 of `{"`).
  // Segment lengths are kept modest on purpose: a real JWT header can be only
  // ~20 characters, and an over-strict pattern silently misses keys, which is
  // the one failure mode a security control must not have.
  { re: /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{6,}/, why: 'a JWT (Supabase/Firebase/Google)' },
  { re: /sb_secret_[A-Za-z0-9_-]+/, why: 'a Supabase secret key' },
  { re: /\bAKIA[0-9A-Z]{16}\b/, why: 'an AWS access key id' },
  { re: /\bAIza[0-9A-Za-z_-]{30,}/, why: 'a Google API key' },
  { re: /\bya29\.[A-Za-z0-9_-]{20,}/, why: 'a Google OAuth token' },
  { re: /xox[baprs]-[A-Za-z0-9-]{10,}/, why: 'a Slack token' },
  { re: /\bgh[pousr]_[A-Za-z0-9]{30,}/, why: 'a GitHub token' },
  { re: /\b[A-Fa-f0-9]{64}\b/, why: 'a 64-char hex string (a hash or a raw key)' },

  // The AI providers this app actually supports. Without these the gate was
  // decoration: an Anthropic key pasted into a VITE_ variable passed both guards and
  // shipped in the bundle, which is the precise failure the scan exists to prevent.
  //
  // Ordered longest-prefix-first so `sk-ant-` and `sk-or-v1-` are reported with their
  // own provider rather than falling through to the bare `sk-` rule.
  { re: /\bsk-ant-[A-Za-z0-9_-]{20,}/, why: 'an Anthropic API key' },
  { re: /\bsk-or-v1-[A-Za-z0-9]{20,}/, why: 'an OpenRouter API key' },
  { re: /\bsk-proj-[A-Za-z0-9_-]{20,}/, why: 'an OpenAI project API key' },
  // Bare `sk-`: requires a long tail so ordinary prose and minified identifiers do
  // not match. Real OpenAI keys are ~48 characters after the prefix.
  { re: /\bsk-[A-Za-z0-9]{32,}/, why: 'an OpenAI-style API key' },
  { re: /\bAIza[0-9A-Za-z_-]{30,}/, why: 'a Google API key (Gemini)' },
];

/* ------------------------------------------------------------------ */
/* Minimal .env parser                                                 */
/*                                                                     */
/* Deliberately hand-rolled rather than adding a dependency: this has   */
/* to run before anything else, and a security guard should not be one   */
/* more package in the tree.                                           */
/* ------------------------------------------------------------------ */

function parseEnvFile(file) {
  if (!existsSync(file)) return {};
  const out = {};
  for (const rawLine of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim().replace(/^export\s+/, '');
    let value = line.slice(eq + 1).trim();
    // Strip matching surrounding quotes; strip comments only outside quotes.
    const m = value.match(/^(['"])([\s\S]*)\1$/);
    if (m) value = m[2];
    else value = value.replace(/\s+#.*$/, '').trim();
    if (key) out[key] = value;
  }
  return out;
}

/**
 * Collects variables the same way Vite does.
 *
 * Vite's precedence, lowest to highest:
 *   .env  <  .env.local  <  .env.[mode]  <  .env.[mode].local
 * Then real process env wins over all of them.
 */
function collectEnv() {
  const files = ['.env', '.env.local', `.env.${mode}`, `.env.${mode}.local`];
  const merged = {};
  for (const f of files) Object.assign(merged, parseEnvFile(join(ROOT, f)));
  for (const [k, v] of Object.entries(process.env)) {
    if (k.startsWith('VITE_')) merged[k] = v;
  }
  return merged;
}

/* ------------------------------------------------------------------ */
/* Check                                                               */
/* ------------------------------------------------------------------ */

const env = collectEnv();
const errors = [];
const warnings = [];

for (const [name, rawValue] of Object.entries(env)) {
  if (!name.startsWith('VITE_')) continue;
  const value = String(rawValue ?? '').trim();
  if (!value) continue;

  if (ALLOWED_PUBLIC.has(name)) {
    // Still value-check: an allowlisted name can be given the wrong value.
    for (const { re, why } of SECRET_VALUE_PATTERNS) {
      if (re.test(value)) {
        // The publishable key is a known-safe shape; do not flag it.
        // Known-public key shapes that would otherwise trip a value pattern.
      if (name.endsWith('PUBLISHABLE_KEY') && re.source.includes('64')) continue;
      // The Firebase web config key begins `AIza` like a privileged Google
      // key, but is a project identifier. Scoped to this exact name so a real
      // credential in any other variable still fails.
      if (name === 'VITE_FIREBASE_API_KEY' && re.source.includes('AIza')) continue;
        errors.push(`${name} is allow-listed as public but its value looks like ${why}.`);
      }
    }
    continue;
  }

  for (const { re, why } of SECRET_NAME_PATTERNS) {
    if (re.test(name)) {
      errors.push(
        `${name} — a VITE_ variable is compiled into the browser bundle, and this name ` +
          `indicates ${why}.\n` +
          `    Move it to a non-VITE_ name and read it in the backend (sidecar/), ` +
          `or add it to ALLOWED_PUBLIC in scripts/guard-env.mjs if it is genuinely public.`
      );
      break;
    }
  }

  for (const { re, why } of SECRET_VALUE_PATTERNS) {
    if (re.test(value)) {
      errors.push(`${name} has a value that looks like ${why}. Values in VITE_ variables are public.`);
    }
  }
}

if (warnings.length) {
  console.warn('\n  warnings:');
  for (const w of warnings) console.warn(`    - ${w}`);
}

if (errors.length) {
  console.error('\n  BUILD BLOCKED — credential would have been published to the browser\n');
  for (const e of errors) console.error(`    x ${e}`);
  console.error(
    '\n  Client-safe variables: VITE_SUPABASE_URL, VITE_SUPABASE_PUBLISHABLE_KEY\n' +
      '  Everything else belongs in a non-VITE_ variable read by sidecar/.\n'
  );
  process.exit(1);
}

const publicVars = Object.keys(env).filter((k) => k.startsWith('VITE_') && env[k]).sort();
console.log(
  `  env guard: ok (${mode})` +
    (publicVars.length ? ` — client vars: ${publicVars.join(', ')}` : ' — no VITE_ variables set')
);
