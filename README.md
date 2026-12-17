# NexGPT

A desktop application for a textile wholesaler: WhatsApp messaging, inventory,
projects, screenshot intelligence and an AI assistant — packaged as a single
installable Windows app.

The UI is a Vite + React SPA; a Node sidecar holds the disk-backed store, the
WhatsApp bridge and any privileged integrations. In the packaged app the sidecar
runs inside the Electron process, so the whole thing is one install.

**Start here:** [DESKTOP.md](DESKTOP.md) — how to run the packaged app, where its
data lives on your machine, and what is and is not deployed to Firebase.

---

## Quick start

```bash
npm install
npm run dev          # Vite dev server + HMR on :5174
npm run sidecar      # backend on :3199 (serves dist/ in production mode)
npm run desktop      # Electron shell against the dev server

npm run check        # one command for the whole gate: typecheck + every test suite
```

Open <http://127.0.0.1:3199> to use the built UI without Electron.

## Build a distributable app

```bash
npm run dist         # NSIS installer  -> release/NexGPT Setup <version>.exe
npm run dist:dir     # unpacked app    -> release/win-unpacked/NexGPT.exe
```

`npm run dist` runs the icon generator, the production build and the packaging
verification gate in order. The installer is **unsigned**, so Windows SmartScreen
warns on first run — click *More info → Run anyway*, or sign it with your own
certificate.

## Configuration

Copy `.env.example` to `.env.local` and fill in what you need. Every value in
`.env.local` that starts with `VITE_` is compiled into the browser bundle and is
therefore **public**. Never put a privileged key in one.

| Variable | Scope | Purpose |
| --- | --- | --- |
| `VITE_SUPABASE_URL` | public | Supabase project URL |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | public | Publishable/anon key |
| `SUPABASE_URL` | server only | Same URL, read by the sidecar |
| `SUPABASE_SERVICE_ROLE_KEY` | server only | Bypasses RLS — never prefix with `VITE_` |
| `VITE_SUPABASE_ENABLE_PROBE` | public | Opt in to the connection probe outside dev |

Three gates enforce this and will **fail the build** rather than warn:

- `scripts/guard-env.mjs` — rejects secret-shaped names *and* values in `VITE_`
- `scripts/scan-dist-secrets.mjs` — scans the built bundle after every build
- `scripts/verify-package.mjs` — walks the packaged output for env files,
  sessions and operator state

## AI providers

Five providers share one client with automatic key rotation, so a depleted
quota degrades to the next key instead of failing:

| Provider | Transport | Notes |
| --- | --- | --- |
| Gemini | `generateContent` | Free tier; paid models are rejected by an allow-list |
| ChatGPT | `chat/completions` | OpenAI; metered |
| Claude | `messages` | Anthropic; needs the direct-browser-access header |
| Space Bunny | `chat/completions` | OpenAI-compatible; base URL is configurable |
| Omni Route | `chat/completions` | OpenRouter-compatible |

Add keys per provider under **AI → AI keys**, then pick the provider and model in
the assistant panel. Keys are stored in this profile's local storage, are never
written to a log or a URL, and never leave the machine except as an auth header.

## Architecture

```
src/            React SPA (routes, modules, design system)
  modules/      feature areas: ai, whatsapp, inventory, radar, snapflow, ...
  shared/       UI primitives, Supabase client, store adapters
sidecar/        Node backend: REST API, disk store, WhatsApp bridge
electron/       main + preload for the desktop shell
scripts/        icon generator and the three build/security gates
```

The backend serves the built SPA, so the Electron window loads from
`http://127.0.0.1:3199` — same-origin, no CORS, and no `file://` fetch
restrictions. See `README-WHOLESALER.md` for the domain model and
`HANDOFF.md` for the operational notes.

## Design language

Monochrome, sharp rectangular geometry, achromatic. Two things follow from that
and are enforced centrally rather than per call site:

- **No rounded corners anywhere.** The whole `borderRadius` scale resolves to `0`
  in `tailwind.config.js`, so every rounded utility compiles to a square.
- **Severity is weight, not hue.** Badges and chips differentiate by fill level
  and text brightness. Red is reserved for genuinely destructive actions.

## Security posture

- `contextIsolation` on, `nodeIntegration` off, renderer sandboxed
- preload exposes read-only metadata and nothing else
- navigation is blocked; external links open in the system browser
- packaged builds ship with devtools disabled, no context menu, no `<webview>`,
  and a Content-Security-Policy injected ahead of `loadURL`

Note honestly: the JavaScript bundle ships to the user's machine and can be read
from `app.asar`. No client-side hardening changes that. What actually protects
credentials is that no secret is ever bundled and that privileged keys live only
in the sidecar.

## Requirements

Node 20+ and Windows for the desktop build. The WhatsApp bridge resolves a local
Chromium (Chrome, Edge or Brave) at runtime rather than bundling a second browser.

## Before it works

Sign-in gates every feature. The Google provider must be enabled on the Firebase project,
with `localhost` and `127.0.0.1` under **Authorised domains** — both are already configured
for `nexworkgpt`.

To confirm the provider is on without opening the console, ask Identity Toolkit to build an
auth URI for it and look at the response:

    POST https://identitytoolkit.googleapis.com/v1/accounts:createAuthUri?key=…
      { "providerId": "google.com", "continueUri": "http://localhost:5174/__/auth/handler" }

HTTP 200 with a `google.com` `authUri` means enabled. HTTP 400 with
`OPERATION_NOT_ALLOWED: The identity provider configuration is not found` means it is not.

Do **not** use `getProjectConfig` for this — it does not return `signInMethods` or
`oauthIdpConfigs` to a web API key, so a correctly configured project returns a response
that looks empty.

## Manual verification

Four things cannot be automated and have not been verified: the Google sign-in
click-through, live Firestore sync between two sessions, WhatsApp delivery to a real phone,
and installing the `.exe` on a machine with an Application Control policy.

**[docs/manual-verification.md](docs/manual-verification.md)** has the exact steps and the
exact observation that decides each one.

## Firebase

- **Project:** `nexhub-github` (all Nex sites share this project).
- **Hosting site:** https://nexgpt.web.app
- **Web app:** `NexGPT Web` (`1:558198861790:web:3eaf41764a945614c1b74f`).
- **Web config (public by design - the apiKey is not a secret):**
  ```js
  { apiKey: "AIzaSyARiystwHlevMcBQQRtmhn6ABlLz72Dzos", authDomain: "nexhub-github.firebaseapp.com",
    projectId: "nexhub-github", storageBucket: "nexhub-github.firebasestorage.app",
    messagingSenderId: "558198861790", appId: "1:558198861790:web:3eaf41764a945614c1b74f" }
  ```

- **Deploy:** `npm run build`, then `firebase deploy --only hosting:nexgpt --project nexhub-github` (requires a hosting block with this site and `"public": "dist"`; `firebase.json` currently only configures Firestore and Database).
- **Authorized domains:** Firebase console -> Authentication -> Settings -> Authorized domains -> add `nexgpt.web.app`.
- **Project quota:** new Firebase projects cannot be created (the org is at its 9-project limit), so sites live inside existing projects.
