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

**The `uid` header on `POST /api/uploads` is currently client-supplied.** It is
used to namespace files per operator, and is validated and sanitised, but it is
not yet derived from a verified session. Do not expose the sidecar to a network —
it binds to loopback — and treat any uid as untrusted until sign-in is enforced
server-side.

**The release build is unsigned**, so Windows SmartScreen warns on first run.

---

## Scope

In scope: the Electron shell, the sidecar, the renderer bundle, the build
pipeline, and the Firebase/RTDB rule files.

Out of scope: vulnerabilities in Firebase, Google Sign-in, or Supabase — report
those to their vendors.
