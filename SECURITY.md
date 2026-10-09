# Security Policy

## Supported versions

| Version | Supported |
| --- | --- |
| 0.1.x | ✅ |

## Reporting a vulnerability

Please report privately rather than opening a public issue. Email the
maintainer, or use GitHub's **Security → Report a vulnerability** on the
repository.

Include: what you did, what you expected, what happened, and the version or
commit. A proof of concept helps a great deal.

You can expect an acknowledgement within a few days and an assessment within two
weeks.

---

## What this project already does

Not aspirational — these are implemented and, where possible, verified.

### The build refuses to ship a secret

Three gates run on every build and packaging job, and they **fail the build**
rather than warn:

| Gate | Catches |
| --- | --- |
| `scripts/guard-env.mjs` | A secret-shaped **name** or **value** in a `VITE_` variable, before compilation |
| `scripts/scan-dist-secrets.mjs` | Credential material in the built bundle |
| `scripts/verify-package.mjs` | Env files, sessions or operator state inside the packaged output |

`VITE_` variables are inlined into the browser bundle by Vite and are therefore
**public**. The guard enforces that distinction rather than trusting convention.

Allow-listed exceptions exist for values that *look* secret but are not — the
Supabase publishable key and the Firebase web config key. Each exemption is
scoped by variable **name**, never by value shape, so pasting a real credential
into any other variable still fails.

### Renderer is sandboxed

| Control | State |
| --- | --- |
| `contextIsolation` | enabled |
| `nodeIntegration` | disabled |
| `sandbox` | enabled |
| Preload surface | read-only metadata; no filesystem, no child processes |
| Navigation | blocked off-origin |
| `window.open` | denied, except a short allow-list of Google/Firebase origins for sign-in |
| DevTools | disabled in packaged builds |
| `<webview>` | refused |
| CSP | injected before `loadURL`, with `object-src`/`base-uri` `none` and a narrow `connect-src` |

### Keys never travel in a URL

Every AI provider authenticates with a **header**. A key in a query string ends up
in server logs, proxy logs and browser history.

---

## Honest limitations

**The JavaScript bundle is not secret.** It ships to the user's machine and lives
in `app.asar`, which anyone can read. No client-side hardening changes that.
What protects credentials is that no secret is ever bundled, and that privileged
keys live only in the sidecar.

**AI provider keys are stored in this profile's local storage.** For a
single-operator desktop app on your own machine that is defensible, but it is not
encrypted at rest. The stronger answer is the OS keychain via the main process;
that is not implemented.

**The upload uid is verified only once `FIREBASE_PROJECT_ID` is set.**

Without it the sidecar has nothing to verify a token against, so it falls back to
the `x-nexgpt-uid` header - the same behaviour as before this change. The response
carries `verified: false` so the client can tell the two cases apart; an unverified
uid is never reported as authenticated.

With `FIREBASE_PROJECT_ID` set, `sidecar/authVerify.cjs` verifies the renderer's
Firebase ID token before deriving the uid:

- RS256 signature against Google's published certificates, with `alg` pinned to
  RS256 so an `alg: none` or HMAC token is refused outright
- `aud` matching the project, and `iss` matching securetoken.google.com/<project>
- `exp` in the future, with 30 seconds of clock skew tolerated
- a non-empty `sub`, which becomes the uid

A header that disagrees with the verified token is rejected rather than silently
corrected, because a mismatch means the client and the session have drifted apart.

The project id is read from `FIREBASE_PROJECT_ID` only, never from
`VITE_FIREBASE_PROJECT_ID`. Enabling signature verification is a security-relevant
mode switch, and a `VITE_` value is inlined into the browser bundle - inferring the
switch from it means a UI config edit or a CI placeholder could change it. That was
not hypothetical: CI wrote a placeholder project id, which switched verification on
and refused every header-only upload.

If it is not set, do not expose the sidecar beyond loopback.

**The release build is unsigned**, so Windows SmartScreen warns on first run.

### Data is partitioned before it is written

Firestore sync runs every business record through `partition()` before it is
written, and the split is tested rather than asserted:

- **Never leaves this machine:** the AI provider key pool, the WhatsApp paired
  session, the local audit log, and transient session state.
- **Sent per account:** stock, contacts, audience lists, campaigns, message logs,
  templates, automation rules and logs, out-of-stock prompts, chat sessions,
  and settings.

Two independent mechanisms guard this. `partition()` is structural — it excludes
whole top-level fields — and a recursive credential scrub catches a key nested
inside an otherwise-synced record, so the guarantee survives the store shape
changing. Both are covered by `npm run test:sync:policy`, which fails the build
if either weakens.

The partition is a deny list on purpose. A new credential-bearing field must fail
in review rather than be shipped to the cloud because nobody remembered to add it
to an allow list.

### Local storage is namespaced per account

Both stores previously persisted to one fixed key. With sign-in in place that was
a cross-account leak: signing in as a second operator on the same machine would
have loaded the first operator's records into the session. Keys are now
`workos::v1:u_<uid>`, resolved at call time from the signed-in account.

Pre-sign-in data has no account attribution, so the first account to sign in on a
machine adopts it. The unscoped original is left untouched — silently discarding
someone's stock list is not an acceptable default. It can be removed once the
operator has confirmed the migration.

### Sign-in gates every feature

Routes render only for a signed-in session, verified in a headless browser: before
sign-in the DOM contains no navigation and `localStorage` is untouched, so no page
can read store state that has not been attributed to an account.

There is no offline or local-only bypass. A build with no Firebase config shows a
setup screen naming the variables to add rather than a way around the gate.
---

## Scope

In scope: the Electron shell, the sidecar, the renderer bundle, the build
pipeline, and the Firebase/RTDB rule files.

Out of scope: vulnerabilities in Firebase, Google Sign-in, or Supabase — report
those to their vendors.
