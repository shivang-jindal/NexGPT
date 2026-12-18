# NexGPT

A **local-first desktop tool for textile wholesalers** that also carries a full
project-capture workspace. Everything runs on your machine; data lives in this
browser's `localStorage` until you export it.

> **Two products, one app.**
> **1. Textile wholesaler** — inventory with an append-only audit log, WhatsApp
> campaigns, and question-based auto-replies with operator prompts for
> out-of-stock situations.
> **2. Project workspace** — capture messy notes, extract tasks/requirements/
> blockers, scan for gaps, snapshot context, and learn from what happened.

---

## Quick start

```bash
npm install
npm run dev          # http://localhost:5173
```

| Script              | What it does                                        |
| ------------------- | --------------------------------------------------- |
| `npm run dev`       | Vite dev server with HMR                             |
| `npm run build`     | Typecheck (`tsc -b`) then production build           |
| `npm run typecheck` | Typecheck only — **actually checks the source**       |
| `npm run preview`   | Serve the production build                           |

> **Note on `typecheck`:** it runs `tsc -b --force`, not `tsc --noEmit`. The
> root `tsconfig.json` has `"files": []` and only project references, so a bare
> `tsc --noEmit` there typechecks *nothing* and always passes. That bug shipped
> in this repo earlier and is fixed.

---

## Feature tour

### Inventory (textile)
- **Stock tracking** by name, code, category, unit (`pcs`/`meters`/`rolls`/`kg`/`dozen`/`set`/`box`), with cost/selling/MRP, HSN code, location and tags. The Stock page can create, edit and delete items, search and filter them, and export the current view as CSV.
- **Set Builder (BOM)** — define composite sets and their components. Link components to real stock items and the page computes **how many sets your current stock can build**, plus material cost and margin.
- **Restock queue** (`/inventory/restock`) — low-stock items are queued with a suggested quantity, marked ordered with a supplier, and received back into stock through the audited adjustment path. The lifecycle is documented in [docs/inventory-and-restock.md](docs/inventory-and-restock.md).
- **Stockout forecast** — the same page ranks items by when they will run out, projected from recorded stock movements, with an adjustable supplier lead time, a confidence label and a suggested purchase quantity. It is an estimate and says so.
- **Append-only audit log** — every create/update/adjust/delete writes an entry with the delta, old → new value, reason, who changed it, and the source. Nothing is ever silently overwritten.
- **Readable change history** (`/inventory/logs`) — the log as sentences (`Qty 120 → 118 · Cost ₹850 → ₹900`), filterable by text, action, source and field, with a summary strip and CSV export.
- **Low-stock alerts** driven by per-item `minQty`.

### WhatsApp
- **Audience** — contacts normalised to E.164, taggable, blockable, grouped into reusable segments.
- **Templates** with `{{variable}}` discovery and a live preview that substitutes sample values.
- **Campaigns** — target a segment, selected contacts, or everyone. Honours **dry-run**, **throttle**, and **per-recipient retries**, and writes one message log per attempt.
- **Message logs** — full inbound/outbound history with CSV export.
- **Follow-up queue** (`/whatsapp/followups`) — every customer whose latest message has no reply after it, ranked by waiting time, with a draft reply from your templates. Placeholders it cannot know are left visible and listed. Blocked and opted-out contacts are shown but cannot be messaged. Inbound messages from the local bridge are merged in, so messages received while the app was closed still appear. See [docs/daily-operations.md](docs/daily-operations.md).
- **Auto-reply rules** — `exact` / `contains` / `startsWith` / `endsWith` / `regex` / `intent` matching, with cooldowns and daily caps.
- **Out-of-stock prompts** — when a rule hits an out-of-stock condition the flow *pauses* for a human: reply "not available", or notify the owner to purchase (optionally logging a restock).

### Gemini assistant
- **Docked sidebar** on every screen — collapsed to a thin right-edge rail, expanded to a full panel. Toggle with **⌘J / Ctrl+J**.
- **Free tier enforced in code.** Requests are hard-restricted to `gemini-2.0-flash`, `gemini-1.5-flash`, `gemini-1.5-flash-8b`. A paid model cannot be selected, even from a stale saved value.
- **Key rotation.** Add as many free keys as you like. When one returns a quota error (`429` / `RESOURCE_EXHAUSTED`) it is **retired automatically** and the next key is used — with a visible notice. Exhausted keys can be revived manually once you top up.
- **Verify before save** — a new key is checked with a 4-token request before it is stored.

### Project workspace
- **MessMap** — paste text or upload screenshots; the extractor pulls out tasks, requirements, deadlines and blockers.
- **Radar** — scans requirements for gaps, conflicts, ambiguities, risks and missing items; resolve with notes.
- **Projects** — overview, requirements, tasks, captures, context, decisions.
- **SnapFlow** — screenshot gallery with AI-parsed cards, reordering, CSV/JSON export.
- **Contextos** — restorable project snapshots; restore in place or fork a snapshot into a new project.
- **Autopsy** — post-mortem that produces a timeline, lessons, and scored insights; promote a lesson to an insight.

### Everywhere
- **Daily digest** on the dashboard — stock, run-out forecast, purchase queue, waiting customers, failed sends and pending decisions in one summary, exportable as Markdown or saved to disk through the local backend.
- **⌘K / Ctrl+K** command palette across projects, tasks, requirements, captures and findings.
- **Quick capture** modal (button or ⌘⇧K).
- Every AI-generated item carries provenance (`Inferred` / `Confirmed` / `Uncertain`) you can accept or reject.

---

## Honest limitations

These are real, not oversights:

1. **WhatsApp cannot auto-send from a browser tab.** Programmatic messaging needs a QR-authenticated session, which requires either a **Tauri WebView** pointed at `web.whatsapp.com` or a **`whatsapp-web.js` sidecar**. Neither is in this build.
   - **What works today:** `wa.me` click-to-chat links. Each recipient opens WhatsApp with the message pre-filled and you tap send. WhatsApp-approved, and genuinely useful at small-wholesaler volume.
   - **What activates later:** the socket transport is already implemented behind `sendViaSocket()` in `src/modules/whatsapp/transport.ts`. It currently returns `unsupported` with an explanation, and the campaign runner marks those recipients `skipped` rather than pretending to succeed. Point it at a sidecar and it turns on.

2. **Gemini calls need your own free API key** from [Google AI Studio](https://aistudio.google.com/apikey). None ships with the app.

3. **The "AI" extraction is a local rule engine**, not a model. `DemoAIProvider` parses text with regex and heuristics. It is deterministic and free, and it is what powers MessMap and Radar out of the box. The Gemini sidebar is a real model and is separate.

4. **Storage is `localStorage`.** Clearing site data deletes everything unless you export first.

---

## Architecture

```
src/
  shared/            # Canonical foundation — single source of truth
    types/           #   domain, inventory, whatsapp, ai, automation, settings
    store/           #   useWorkOSStore (projects) + persistence
    components/
      ui/            #   Button, Badge, Card, Modal, Drawer, Input, Toast…
      layout/        #   PageHeader, Panel, Empty
      ai/            #   GeminiSidebar
    ai/              #   AIFacade + DemoAIProvider
    data/            #   demoProjects seed
  store/             # Second domain slice: textile wholesaler
    workosStore.ts   #   inventory, WhatsApp, AI keys, automation
    geminiKeyStore.ts#   Gemini key pool with rotation
    chatStore.ts     #   chat session history
  modules/           # Feature screens (routed)
  layouts/           # GlobalSearch, CaptureModal
```

### Conventions
- Import from `@/shared`, not individual files — the internal layout can move.
- `src/shared/types.ts` intentionally shadows the sibling `src/shared/types/`
  directory. **Do not add a `types/index.ts` barrel** — module resolution
  prefers the file, so it would become dead code.
- Both domain slices persist independently
  (`workos::v1` and `workos-wholesaler::v1`); both hydrate on first run with a
  demo dataset so the app is never a blank slate.
- On a genuine first run the demo data loads; once a session has persisted, real
  data always wins.

### Design system
Semantic classes (`.btn`, `.card`, `.badge`, `.input`, `.textarea`, `.tab-item`,
`.ai-confirmed` …) are defined once in `src/index.css` and composed with Tailwind
utilities in components. Change the primitive, change it everywhere.

Radius is deliberately restrained and depth comes from hairline borders plus a
single soft shadow. The palette is a dark, warm-neutral system ("Ember"): a
near-black base with an ambient aurora behind it, translucent glass panels, and
one brass accent reserved strictly for action and focus. `rounded-full` is
reserved for genuine pills — status badges, filter chips, avatars.

**The colour ramps are inverted.** In `tailwind.config.js`, `ink` and `brand`
run *dark → light* as the number climbs (`ink-50` is the darkest step,
`ink-950` the lightest). That is deliberate: it means `text-ink-900` resolves to
near-white on any surface without touching a single call site, and
`border-ink-200` resolves to a subtle dark hairline rather than a glaring light
one. Two consequences to remember when editing:

- `ink-50` is the darkest step, so it doubles as the text colour for anything
  sitting on a **light** fill (e.g. an active chip `bg-ink-800`).
- `surface.*` are `rgb(255 255 255 / <alpha>)`, so panels are genuinely
  translucent. Do **not** append an opacity modifier to them
  (`bg-surface/90` would generate invalid CSS) — use `surface.solid`,
  `surface.sunken`, or the `night.*` ramp instead.

**Text-overlap guard.** Grid items default to `min-width: auto`, which resolves
to min-content — so one unbreakable string (a URL, a product code) is enough to
widen a track and shove the page into horizontal scroll. `src/index.css` sets
`.grid > * { min-width: 0 }`, which lets long text ellipsis via the `.truncate-1`
/ `.line-clamp-*` helpers instead of breaking the layout. Scoped to grid, not
flex: flex children often need their intrinsic width, and `min-w-0` is the
explicit opt-in there.

**Contrast is verified, not assumed.** Every text node on every route is checked
against its composited background for WCAG AA at its rendered size. The muted
workhorse token is `text-ink-500`, which carries most secondary copy — if you
change the ramp, re-run that check rather than trusting the hex values.

---

## Local backend

`npm run dev:all` starts Vite **and** a local Node service on
`http://127.0.0.1:3199`. The app works fully without it — the browser alone
uses `localStorage` — but the backend is what makes this an application rather
than a web page. `/settings` shows its status and drives everything below.

| Route | Purpose |
| --- | --- |
| `GET /health` | Liveness probe. |
| `GET/PUT/DELETE /api/storage/:key` | Durable JSON documents on disk, in `data/`. |
| `GET /api/storage` | Lists stored documents with size and modified time. |
| `GET/PUT /api/terminal/config` | Terminal consent state and allow-list. |
| `POST /api/terminal/run` | Runs one allow-listed binary. |
| `GET /status`, `POST /qr`, `POST /logout` | WhatsApp link state. |
| `POST /send`, `POST /send-bulk` | WhatsApp sending. |
| `GET /inbound` | Recent inbound messages. |

Writes are atomic (temp file then rename), so a crash mid-write cannot leave a
truncated document.

### Terminal access

So you never need to open a terminal, the app can run commands for you from
`/settings`. The trust model is deliberately narrow:

- **Off by default.** Nothing executes until you press *Grant access*.
- **Allow-list only.** `node`, `npm`, `git`. Anything else is refused with 403.
- **No shell.** Arguments are passed as a JSON array to a process spawn with
  `shell: false`, so `;` and `&&` are inert and a request cannot chain into a
  second command. On Windows `npm` is routed through `node npm-cli.js` rather
  than the `npm.cmd` shim, precisely so no shell is ever involved.
- **Request arguments replace** the allow-list defaults rather than appending,
  so nothing can be smuggled in twice.
- **Revoking is immediate** — it takes effect on the backend, not just in the UI.

Consent is persisted in `sidecar/config.json` (git-ignored). This is a
convenience for routine, non-destructive checks — it is not a general-purpose
remote shell, and it is not a substitute for you understanding what you run.

### What is *not* cloud

Storage is local disk. There is no cloud sync, no multi-user, and no auth: the
service binds to `127.0.0.1` and CORS allows loopback origins only. If you put
this behind a network or a shared machine, you are responsible for the access
controls. See [Cloud sync (optional)](#cloud-sync-optional) for the intended
path.

---

## Desktop app

NexGPT ships as a real Windows application, not a website you visit.

```bash
npm run dist
```

That produces two artefacts in `release/`:

| File | What it is |
| --- | --- |
| `NexGPT-0.1.0-x64.exe` | NSIS installer — choose install location, creates desktop and Start-menu shortcuts |
| `NexGPT-0.1.0-portable.exe` | Single-file build, runs with no installation |

For development with hot reload, `npm run desktop:dev` starts the app against
the Vite dev server.

### Why Electron and not Tauri

Tauri was scaffolded first and then abandoned. Tauri ships no JavaScript
runtime, and the entire backend here — durable storage, the consent-gated
terminal, Supabase, and the WhatsApp bridge — is Node. Under Tauri that would
have meant bundling a portable Node runtime and hand-rolling a startup
handshake, and Rust is not installed on this machine, so the result could not
have been verified. Electron runs the existing backend unmodified.

### How the app is put together

The Node backend *is* the application. `electron/main.cjs` does three things:

1. Spawns `sidecar/server.cjs` using Electron's own bundled Node
   (`ELECTRON_RUN_AS_NODE`), so users install nothing.
2. Waits for `/health` to answer before showing the window.
3. Opens the window pointed at the backend.

Pointing the window at `http://127.0.0.1:3199` rather than loading
`dist/index.html` from `file://` is deliberate: the UI and the API then share
an origin, so there is no CORS negotiation and none of the `file://`
restrictions on `fetch`. The backend serves `dist/` itself, with an SPA
fallback for client-side routes.

The renderer is sandboxed with `contextIsolation` on and `nodeIntegration`
off. The preload bridge exposes only read-only metadata.

### Where data lives

`app.asar` is read-only, so nothing is written inside the installation. When
packaged, every writable path moves to a per-user directory:

| What | Packaged location |
| --- | --- |
| JSON data store | `%APPDATA%\NexGPT\data` |
| WhatsApp paired-device session | `%APPDATA%\NexGPT\auth` |
| Operator settings (terminal consent) | `%APPDATA%\NexGPT\config.json` |
| Inbound message log | `%APPDATA%\NexGPT\inbound.jsonl` |
| Optional server secrets | `%APPDATA%\NexGPT\.env` |

Source runs keep the original locations (`data/`, `sidecar/.auth/`, …) so
nothing is orphaned. The boot banner prints the state directory.

### WhatsApp in the desktop app

The local bridge is unchanged, but Chromium is now resolved at runtime instead
of assumed: `WORKOS_CHROME_PATH`, then Puppeteer's own download, then an
installed Chrome, Edge or Brave. That means a fresh install can pair WhatsApp
using the browser already on the machine, with no 150 MB second browser
shipped inside the app. If none is found, the Connect page says exactly that
instead of failing silently.

Still an unofficial WhatsApp protocol. Only message people who opted in.

---

## Supabase

Supabase is the intended **primary relational store**. What exists today is
the *connection architecture only* — deliberately no schema and no queries.

### Setup

```bash
npm install @supabase/supabase-js
cp .env.example .env.local
```

Then fill in `.env.local` (values from Supabase → Project Settings → API):

```bash
# browser-safe
VITE_SUPABASE_URL=https://<project-ref>.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...

# backend only, never shipped to the browser
SUPABASE_URL=https://<project-ref>.supabase.co
SUPABASE_SERVICE_ROLE_KEY=...
```

`.env.local` is a **development-only** file. It is git-ignored and excluded
from every packaged artefact. For a packaged install, put the server-side
values in `%APPDATA%\NexGPT\.env` instead — see [Security](#security).

Restart `npm run dev` — Vite only reads env files at startup.

Then open **Settings → Supabase → Test connection**.

### Why the variables are `VITE_` and not `NEXT_PUBLIC_`

The Supabase + Next.js guides use `NEXT_PUBLIC_SUPABASE_URL`. This project is
**not** Next.js — it is a Vite SPA plus a local Node backend. Vite only inlines
`VITE_`-prefixed variables into the client bundle, so a `NEXT_PUBLIC_` name
would be silently absent in the browser and the client would fail to
initialise with no obvious cause.

### Where the code lives

| File | Role |
| --- | --- |
| `src/shared/services/supabase/env.ts` | Reads and **validates** the public config. Returns a discriminated union, never throws. |
| `src/shared/services/supabase/client.ts` | Browser client singleton. Returns `null` when unconfigured. |
| `src/shared/services/supabase/types.ts` | Empty `Database` type — the landing place for generated types. |
| `src/shared/services/supabase/health.ts` | Key-free connection probe. |
| `src/shared/services/supabase/index.ts` | Public surface. Import from here. |
| `sidecar/supabase.cjs` | Server-side config + probe. The only place a privileged key is read. |
| `sidecar/server.cjs` | `GET /api/supabase/status`, `POST /api/supabase/probe`. |

There is no `utils/supabase/server.ts` or `middleware.ts` here on purpose:
those exist for Next.js request-scoped servers and cookie middleware. This app
has no SSR and no middleware runtime, so the equivalent "server" is the
Node backend in `sidecar/`.

### How access works

**Browser** — `getSupabaseClient()` returns a cached `SupabaseClient` typed
against `Database`, or `null` when Supabase is not configured. The app is fully
usable without it (local storage + the disk backend), so it degrades instead of
throwing. Use `requireSupabaseClient()` only where Supabase is genuinely
required.

**Backend** — `sidecar/` reads `SUPABASE_SERVICE_ROLE_KEY` from `process.env`
and exposes only a configuration report plus the same read-only probe.

### The connection test

`probeSupabaseConnection()` and `POST /api/supabase/probe` issue exactly two
read-only GETs:

1. `{url}/auth/v1/health` — GoTrue liveness, no key required.
2. `{url}/rest/v1/` — PostgREST root, which also proves the key is accepted.

This deliberately avoids `supabase.from(...).select()`: no tables exist yet,
and RLS would reject the read regardless, so a table query could not tell you
whether the *connection* works. A 401/403 on step 2 means "the project is
reachable but the key is wrong", which is a different problem from "the network
is down" — the probe reports them separately.

The probe never returns or logs key material, and is disabled outside
development unless `VITE_SUPABASE_ENABLE_PROBE=true`.

### Security

- **Only the publishable key reaches the browser.** It is designed to be public
  *because RLS is the authorisation boundary*. With RLS disabled, a publishable
  key is enough to read the entire database.
- **The service-role key bypasses RLS.** It has no `VITE_` prefix so Vite
  cannot inline it, and `vite.config.mts` denies `.env*` to the dev server's
  filesystem route. It is read only by `sidecar/`.
- Both layers **actively refuse a privileged key in a public variable**.
  `env.ts` rejects any `VITE_SUPABASE_PUBLISHABLE_KEY` that is not
  publishable/anon-shaped, and `sidecar/supabase.cjs` classifies the service key
  and warns when it finds a publishable or `anon` key there — the exact
  mistake that otherwise produces silently non-elevated access.
- No key material is ever returned by any endpoint or logged.
- Authorisation must be enforced in Postgres (RLS) and/or in the backend —
  never in the UI.

#### Which variables are client-safe

Anything with the `VITE_` prefix is **compiled into the JavaScript bundle as a
string literal**. It is public the moment the app ships. Only these are
allow-listed:

| Variable | Why it is safe |
| --- | --- |
| `VITE_SUPABASE_URL` | A hostname. Not a secret. |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Designed to be public; RLS is what actually protects data. |
| `VITE_SUPABASE_ENABLE_PROBE` | A boolean. |

#### Which credentials stay server-side

These are read by `sidecar/` from `process.env` and **must never** carry a
`VITE_` prefix:

| Variable | Consequence of leaking it |
| --- | --- |
| `SUPABASE_SERVICE_ROLE_KEY` | Full bypass of Row Level Security — read, write and delete every table. |
| Cloudflare R2 secret / access key | Read or overwrite all stored objects. |
| Firebase Admin credentials | Full admin access to RTDB and Firestore. |
| WhatsApp Cloud API token | Send messages as the business number. |
| Any future server secret | Whatever it unlocks. |

#### This is enforced, not just documented

Three checks run automatically, and all three were tested by deliberately
attempting a leak:

| Script | When | What it does |
| --- | --- | --- |
| `npm run guard:env` | first step of `npm run build` | Fails the build if a `VITE_` name looks secret-like, or if any `VITE_` *value* looks like real key material (JWT, `sb_secret_`, PEM block, AWS/Google/Slack/GitHub token). |
| `npm run scan:dist` | last step of `npm run build` | Scans the built `dist/` for key material and for forbidden filenames. Checks what actually shipped, not what was declared. |
| `npm run verify:package` | last step of `npm run dist` | Walks `release/` and fails if any `.env*`, `.npmrc`, key file, WhatsApp session, operator config or `data/` directory shipped. |

Verified behaviour, by test rather than assertion:

| Attempt | Result |
| --- | --- |
| `VITE_SUPABASE_SERVICE_ROLE_KEY=sb_secret_…` | **build blocked** (name and value both flagged) |
| A JWT hidden inside `VITE_APP_CONFIG={"jwt":"…"}` | **build blocked** |
| `VITE_STUFF=-----BEGIN RSA PRIVATE KEY-----` | **build blocked** |
| Legitimate `VITE_SUPABASE_URL` + publishable key | **passes** |

Packaging negations live in `package.json` → `build.files` and exclude
`.env`, `.env.*` and every variant at any depth, plus `sidecar/.auth/`,
`sidecar/config.json`, `sidecar/inbound.jsonl`, `data/` and key files.
`extraResources` is deliberately empty. `.env.example` — placeholders only — is
the single env file that is tracked, and `.gitignore` covers `.env`,
`.env.*`, `*.env` and `*.env.*` with an explicit `!.env.example` exception.

**If a credential is needed at runtime, supply it — do not embed it.** A
packaged install reads, in order: real OS environment variables, then
`%APPDATA%\NexGPT\.env` if you create one. Nothing is bundled.

### What still needs doing

1. Design the schema, then apply it as SQL migrations. **Enable RLS on every
   table** — your project has automatic RLS on, which helps, but it is not a
   substitute for writing policies.
2. Generate types and wire them in (see the instructions at the top of
   `types.ts`).
3. Decide the tenancy model — users, organizations, membership, roles — and
   express it in policies. No auth UI exists yet.
4. Replace local storage with real reads/writes behind a feature flag, keeping
   the offline path authoritative until you are confident.

### Where Firebase and R2 will go

The intended split is Supabase for relational data, Firebase RTDB for rapidly
changing realtime state, Firestore for selected documents, and Cloudflare R2
for large binaries. None of the latter three are implemented. When they arrive
they belong as sibling modules under `src/shared/services/`, each owning its
own client and error handling, with feature code depending on the barrel rather
than on a vendor. Nothing in the current code imports a Supabase client
directly, so that split will not require rewrites.

---

## Cloud sync (optional)

Local-first is the default and works fully offline. If you later want sync:

- **Supabase** (already wired for the connection; see above) — Postgres free tier
- **Cloudflare D1** (SQLite, free tier) + KV/R2
- **Turso / libSQL** — SQLite with generous free tier and sync replicas
- **PocketBase** — self-host or managed, file/SQLite based

Add it behind a toggle so the offline path stays authoritative.
