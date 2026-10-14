/**
 * Checks whether the Google sign-in provider is actually enabled on the Firebase project.
 *
 * ## Why this script exists
 *
 * The first attempt at answering this question concluded that the provider was **disabled**,
 * from a `getProjectConfig` response containing only `projectId` and `authorizedDomains` —
 * no `signInMethods`, no `oauthIdpConfigs`, no `idpConfigs`. That reads exactly like a
 * project with nothing enabled. It was wrong; the provider was on, and a screenshot of the
 * Firebase console said so.
 *
 * The mistake was treating an absent field as evidence. **`getProjectConfig` does not return
 * provider lists to a web API key at all**, so its silence carries no information. A
 * conclusion drawn from it is drawn from nothing.
 *
 * ## The rule this script follows
 *
 * Never ask "is X present?" against a response whose *absence* is not meaningful. Instead,
 * ask a question whose **outcome differs** when X is enabled, and run a control that is known
 * to be off.
 *
 * `accounts:createAuthUri` does exactly that. It resolves a provider or refuses it, and a
 * disabled provider fails loudly — so a success means something.
 *
 * Usage:  node scripts/check-auth-provider.mjs
 * Exits 0 when Google is enabled, 1 when it is not, 2 when it cannot be determined.
 */
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

const root = process.cwd();

/** The public web API key, read from the build rather than from .env.local. */
function apiKeyFromBundle() {
  const assets = path.join(root, 'dist', 'assets');
  let names;
  try {
    names = readdirSync(assets).filter((f) => f.endsWith('.js'));
  } catch {
    return null;
  }
  for (const name of names) {
    const m = /AIza[A-Za-z0-9_-]{35}/.exec(readFileSync(path.join(assets, name), 'utf8'));
    if (m) return m[0];
  }
  return null;
}

const key = apiKeyFromBundle();
if (!key) {
  console.error('  Could not find a Firebase API key in dist/. Run `npm run build` first.');
  process.exit(2);
}

const authUri = (providerId) =>
  fetch(
    `https://identitytoolkit.googleapis.com/v1/accounts:createAuthUri?key=${key}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        providerId,
        continueUri: 'http://localhost:5173/__/auth/handler',
      }),
    },
  ).then(async (r) => ({ providerId, status: r.status, body: await r.json() }));

console.log('\n=== is the Google sign-in provider enabled? ===');
console.log('  Asking Identity Toolkit to build an auth URI for it.');
console.log('  A disabled provider is refused, so success is meaningful.\n');

const [google, controlOff, controlInvalid] = await Promise.all([
  authUri('google.com'),
  authUri('phone'),
  authUri('totally.bogus-provider'),
]);

const describe = (r) =>
  r.status === 200
    ? 'HTTP 200 — provider resolved'
    : `HTTP ${r.status} — ${(r.body?.error?.message || '').slice(0, 72)}`;

console.log(`  google.com            ${describe(google)}`);
console.log(`  phone      (control)  ${describe(controlOff)}`);
console.log(`  bogus       (control)  ${describe(controlInvalid)}`);

// The controls are the point. If a known-disabled provider also returned 200, this endpoint
// would tell us nothing and the whole check would be worthless.
const controlsBehave = controlOff.status !== 200 && controlInvalid.status !== 200;

console.log('');
if (!controlsBehave) {
  console.log('  INCONCLUSIVE — the controls did not fail as they should.');
  console.log('  This endpoint cannot distinguish enabled from disabled right now, so its');
  console.log('  result says nothing either way. Check the Firebase console instead.');
  process.exit(2);
}

console.log('  Controls behave correctly (both refused), so the result below is meaningful.');
console.log('');

if (google.status === 200 && google.body?.authUri) {
  const clientId = /client_id=([^&]+)/.exec(google.body.authUri)?.[1] || '(not shown)';
  console.log('  RESULT: Google sign-in IS enabled.');
  console.log(`  OAuth client: ${clientId}`);
  console.log('');
  console.log('  What still needs a person: completing the sign-in. An automated browser has');
  console.log('  no Google session, so the handshake can be verified up to the consent screen');
  console.log('  and no further. See docs/manual-verification.md, section 1.');
  process.exit(0);
}

console.log('  RESULT: Google sign-in is NOT enabled.');
console.log(`  Firebase replied: ${(google.body?.error?.message || '').slice(0, 120)}`);
console.log('');
console.log('  Enable it: Firebase console -> Authentication -> Sign-in method -> Google,');
console.log('  set a support email address, then Enable. The support email is the required');
console.log('  field and the usual reason the button stays disabled.');
process.exit(1);