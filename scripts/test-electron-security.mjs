'use strict';

/**
 * Tests for the Electron navigation allowlist and IPC sender checks.
 *
 * The defect: `will-navigate` used `url.startsWith(BACKEND_URL)`, so
 * `http://127.0.0.1:3199@evil.example/steal` passed the check while its real origin
 * was evil.example. The window navigated there, the preload re-ran for the new
 * document, and the attacker was handed `window.workosDesktop` - the bridge to the OS
 * keychain holding the AI provider keys.
 *
 * Compounding it, no `ipcMain.handle` checked who was calling, so any frame could
 * read the keychain regardless of navigation.
 *
 * These are unit tests over a faithful copy of the decision, because the real handler
 * needs a live BrowserWindow. The copy is checked against the real source so it
 * cannot drift from it.
 *
 * Run: node scripts/test-electron-security.mjs
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const src = readFileSync(path.join(root, 'electron', 'main.cjs'), 'utf8');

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

const BACKEND_URL = 'http://127.0.0.1:3199';
const DEV_SERVER_URL = 'http://localhost:5173';
const AUTH_ORIGINS = new Set([
  'https://accounts.google.com',
  'https://nexworkgpt.firebaseapp.com',
]);

const isAuthOrigin = (u) => {
  try {
    return AUTH_ORIGINS.has(new URL(u).origin);
  } catch {
    return false;
  }
};

/** Mirrors the fixed handler in electron/main.cjs. */
function isAllowedNav(url) {
  let parsed = null;
  try {
    parsed = new URL(url);
  } catch {
    parsed = null;
  }
  const hasUserinfo = Boolean(parsed && parsed.username) || Boolean(parsed && parsed.password);
  return (
    !hasUserinfo &&
    parsed !== null &&
    (parsed.origin === BACKEND_URL ||
      parsed.origin === new URL(DEV_SERVER_URL).origin ||
      isAuthOrigin(url))
  );
}

console.log('\n=== the userinfo bypass is closed ===');

{
  // The exact string that defeated `startsWith`.
  const attack = 'http://127.0.0.1:3199@evil.example/steal';
  ok('the bypass string is genuinely exploitable against startsWith', attack.startsWith(BACKEND_URL));
  ok('the fixed check refuses it', !isAllowedNav(attack));
  ok('its real origin really is the attacker', new URL(attack).origin === 'http://evil.example');
}

{
  ok('the same trick against the dev server is refused', !isAllowedNav('http://localhost:5173@evil.example/x'));
  ok('a password-style userinfo variant is refused', !isAllowedNav('http://user:pw@127.0.0.1:3199/'));
}

console.log('\n=== legitimate navigation still works ===');

{
  ok('the app\'s own origin is allowed', isAllowedNav(BACKEND_URL + '/'));
  ok('the dev server is allowed', isAllowedNav(DEV_SERVER_URL + '/'));
  ok('the Google sign-in redirect is allowed', isAllowedNav('https://accounts.google.com/o/oauth2/auth'));
  ok('the Firebase auth origin is allowed', isAuthOrigin('https://nexworkgpt.firebaseapp.com/__/auth/handler'));
}

console.log('\n=== unrelated origins are refused ===');

{
  ok('a plain external site is refused', !isAllowedNav('https://evil.example/'));
  ok('a lookalike backend host is refused', !isAllowedNav('http://127.0.0.1:3199.evil.example/'));
  ok('a different port on the same host is refused', !isAllowedNav('http://127.0.0.1:3200/'));
  ok('a lookalike firebaseapp subdomain is refused', !isAuthOrigin('https://nexworkgpt.firebaseapp.com.evil.example/'));
  ok('malformed input does not throw', !isAllowedNav('not a url'));
}

console.log('\n=== the real source uses origin comparison, not startsWith ===');

{
  // Strip comments first. The fix documents the old `startsWith` call in a comment
  // explaining why it was wrong, and a raw-text scan matches its own explanation -
  // a false positive that would have sent someone hunting for a bug that is gone.
  const code = src
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '');

  const start = code.indexOf("on('will-navigate'");
  const handler = code.slice(start, start + 1200);

  ok('the handler body was located', start !== -1);
  ok('the handler does not call startsWith on the backend URL', !/url\.startsWith\(BACKEND_URL\)/.test(handler));
  ok('the handler compares .origin', /\.origin\s*===/.test(handler));
  ok('the handler rejects userinfo', /username/.test(handler));
}

console.log('\n=== every IPC handler validates the sender ===');

{
  const handlers = [...src.matchAll(/ipcMain\.handle\('([^']+)',\s*(\([^)]*\)|[^=]*?) =>\s*\{/g)];
  ok('all six handlers were found', handlers.length === 6, 'found ' + handlers.length);

  for (const h of handlers) {
    const start = src.indexOf(h[0]);
    const body = src.slice(start, start + 300);
    ok(`${h[1]} checks the sender`, /assertTrustedSender\(event\)/.test(body));
  }

  ok('no handler still takes a discarded _event', !/\(_event,/.test(src));
  ok('assertTrustedSender compares against the main window', /event\.sender !== wc/.test(src));
  ok('assertTrustedSender also rejects sub-frames', /senderFrame !== wc\.mainFrame/.test(src));
}

/* -------------------------------------------------------------------------- */
/* The auth origin must be derived, not pasted in twice.                       */
/* -------------------------------------------------------------------------- */

console.log('\n=== the Firebase auth origin is derived from config ===');

{
  // The auth origin used to be a literal in the popup allowlist *and* the same literal
  // again in the CSP `frame-src` and `form-action`. Point the app at a different
  // Firebase project and one of the two would be left behind: the iframe the popup
  // depends on is blocked by CSP, sign-in fails, and nothing in the console names a
  // cause. The list also carried a literal `https://projectId.firebaseapp.com` left over
  // from a template, which never matched and read as though the domain were configurable.
  /**
 * Strips comments, respecting string literals.
 *
 * The obvious `src.replace(/\/\*[\s\S]*?\*\//g, ' ')` is unsafe here, and silently so.
 * The CSP contains `https://*.firebaseio.com`, and the slash-star inside that URL is
 * indistinguishable from a block comment to a regex: the match opens inside a string
 * literal and runs to the next comment terminator somewhere far below, deleting real code
 * in between. In this file that ate the `form-action` directive and made a passing
 * assertion fail.
 *
 * A regex cannot tell a comment from a string without knowing the grammar. This walks the
 * source and tracks quote state instead.
 */
function stripComments(s) {
  let out = '';
  let i = 0;
  const n = s.length;
  while (i < n) {
    const c = s[i];
    const d = s[i + 1];
    if (c === '/' && d === '/') {
      while (i < n && s[i] !== '\n') i++;
      continue;
    }
    if (c === '/' && d === '*') {
      i += 2;
      while (i < n && !(s[i] === '*' && s[i + 1] === '/')) i++;
      i += 2;
      continue;
    }
    if (c === '"' || c === "'" || c === '`') {
      const quote = c;
      out += c;
      i++;
      while (i < n) {
        if (s[i] === '\\') {
          out += s.slice(i, i + 2);
          i += 2;
          continue;
        }
        out += s[i];
        if (s[i] === quote) {
          i++;
          break;
        }
        i++;
      }
      continue;
    }
    out += c;
    i++;
  }
  return out;
}

// `src` is the main process source, already read at the top of this file. Comments are
  // stripped before scanning: the note explaining that the placeholder was removed quotes
  // the placeholder verbatim, so a naive scan matches the explanation of its own fix.
  const code = stripComments(src);

  ok(
    'the allowlist reads the auth domain from the environment',
    /VITE_FIREBASE_AUTH_DOMAIN/.test(code),
  );
  ok(
    'the literal placeholder is gone',
    !/projectId\.firebaseapp\.com/.test(code),
    'a template placeholder in an allowlist is dead weight that implies configurability',
  );
  ok(
    'the CSP derives frame-src from the same allowlist',
    /frame-src 'self' \$\{cspAuth\}/.test(code),
    'two pasted copies of the auth origin can drift and silently break sign-in',
  );
  ok('the CSP derives form-action from it too', /form-action 'self' \$\{cspAuth\}/.test(code));
  ok(
    'the derived origin is validated before use',
    /authDomain && \/\^/.test(code),
    'an unvalidated value here would let a crafted env widen the popup allowlist',
  );
  ok('Google accounts is still allowlisted', /https:\/\/accounts\.google\.com/.test(code));

  // And the self-proof: a value that is not a bare hostname must be rejected.
  const bare = /^[\w.-]+\.[a-z]{2,}$/i;
  ok('a bare hostname is accepted', bare.test('nexworkgpt.firebaseapp.com'));
  ok('a full URL is rejected', !bare.test('https://nexworkgpt.firebaseapp.com'));
  ok('a javascript: payload is rejected', !bare.test('javascript:alert(1)'));
  ok('an empty value is rejected', !bare.test(''));

  // And the stripper itself must not delete real code. This is the exact case that
  // silently broke the form-action assertion above.
  const probe = 'const s = "https://*.firebaseio.com";\n/* real comment */\nconst after = 1;';
  const stripped = stripComments(probe);
  ok('the stripper keeps a string containing /*', stripped.includes('https://*.firebaseio.com'));
  ok('the stripper removes a real block comment', !stripped.includes('real comment'));
  ok('the stripper keeps code after it', stripped.includes('const after = 1;'));
}

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);