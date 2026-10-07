# Where things stand

**Status: complete and verified.** Build green, 0 TypeScript errors, all routes
render with no console errors.

---

## Desktop app

NexGPT is now a real Windows application, not a website. `npm run dist` produces
an NSIS installer and a portable single-file build in `release/` (~86 MB each).

**The abandoned Tauri scaffold was deleted.** It had no `build.rs`, no
`lib.rs`, no `capabilities/`, no icons, no Rust toolchain on this machine, and
Tauri ships no JavaScript runtime — the whole backend here is Node. Electron
runs `sidecar/server.cjs` unmodified via `ELECTRON_RUN_AS_NODE`.

Two non-obvious things that cost real debugging time, recorded so nobody
repeats them:

1. **The window must be pointed at the backend, not at `dist/index.html` via
   `file://`.** Same-origin means no CORS negotiation and no `file://` fetch
   restrictions. The backend serves `dist/` with an SPA fallback.
2. **`cwd` for the spawned backend must be a real directory.** In a packaged
   app `__dirname` is `.../resources/app.asar`, which is a *file*; using it as
   `cwd` makes `spawn` fail with a bare `ENOENT` that looks like a missing
   executable. Use `app.getPath('userData')`. `app.asar` itself is readable by
   the child, so the script path pointing into the archive is fine.

`app.asar` is read-only, so all writable state (data, WhatsApp session,
operator settings) moves to `%APPDATA%\NexGPT` when packaged. Source runs keep
the original locations so nothing is orphaned.

**Verified:** the packaged app launches, its backend comes up in ~8s, every
route returns 200, and `dataDir` resolves to `%APPDATA%\NexGPT\data`.

## Credential handling

`VITE_`-prefixed variables are inlined into the bundle as string literals, so
they are public on ship. Three automated checks enforce the boundary, and all
three were tested by attempting an actual leak:

| Check | Runs |
| --- | --- |
| `guard-env.mjs` | first step of `npm run build` |
| `scan-dist-secrets.mjs` | last step of `npm run build` |
| `verify-package.mjs` | last step of `npm run dist` |

A `VITE_SUPABASE_SERVICE_ROLE_KEY`, a JWT hidden inside a JSON value, and a PEM
block were each confirmed to **block the build**; legitimate public config
passes. The first JWT test *failed* at first because the regex demanded a
23-character first segment — the real header was 20. Tightening a security
pattern until it stops matching is the failure mode to watch for.

Packaged installs read server secrets from OS environment variables or
`%APPDATA%\NexGPT\.env`. Nothing is bundled. See README-WHOLESALER.md
→ Security for the full variable classification.

## Aesthetics notes

Four problems were reported and fixed:

1. **Repeated icons.** The sidebar reused one glyph per section — five
   `MessageCircle`s, three `Package`s, three `Sparkles`s — which made it read
   as a wall of identical marks. Every nav item now has its own silhouette
   (24 items, 24 distinct icons, verified in-browser by SVG path signature).

2. **Over-rounded, "generated" look.** Rounded-everything is the clearest tell
   of AI-generated UI, so the custom radius steps were cut at the token level
   (`xl2/xl3/xl4`: 1.25/1.5/2rem → 0.75/1/1.25rem). `rounded-full` is now
   reserved for genuine pills — status badges, filter chips, avatars.

3. **Palette.** Now a dark, warm-neutral system ("Ember"): near-black base
   with an ambient aurora, translucent glass panels with hairline borders and
   a top-edge highlight, and a single desaturated brass accent for action and
   focus. `Plus Jakarta Sans` at weight 800 with `-0.035em` tracking for
   `h1`/`h2`, so the display voice reads as deliberate typography.

4. **~109 dead `accent-*` classes.** `accent-amber`, `accent-violet`,
   `accent-rose`, `accent-mint` and `accent-sky` were referenced across the
   codebase but **did not exist in `tailwind.config.js`**. Tailwind silently
   emits nothing for an unknown class, so every one of those icon boxes,
   hovers and text colours had been rendering as no-ops. The scale is now
   defined, so ~109 previously invisible styles are live.

### Dark-theme migration notes (read before editing colours)

The `ink` and `brand` ramps are **inverted**: low numbers are dark, high
numbers are light. This is what let ~450 call sites migrate by editing tokens
instead of components, but it is a trap:

- `ink-50` is the darkest step, so it is the text colour for anything on a
  **light** fill (`bg-ink-800 text-ink-50`).
- `surface.*` are `rgb(255 255 255 / <alpha>)`. Never append an opacity
  modifier — `bg-surface/90` generates invalid CSS. Use `surface.solid`,
  `surface.sunken` or the `night.*` ramp.
- `bg-ink-50` / `bg-ink-100` were remapped to `bg-night-900` / `bg-night-800`,
  because as *fills* the low ink steps are indistinguishable from the page.
- Tailwind's `dark:` variants (76 of them) were removed: the app is dark-only
  and the base classes now carry the dark values. Leaving them would have
  overridden headings with near-black text on a dark card.

**Verify colours by measurement, not by reading hex values.** A contrast
checker that composites ancestor backgrounds (handling alpha) across every text
node on every route is what caught the 80%-opaque white sidebar, the light
`bg-amber-50` callouts, and `.btn-primary` using `ink-950` (the *lightest*
step) for text on a light brass fill. All three looked correct in the source
and were invisible or illegible in the browser.

---

## Resume in two commands

```bash
npm install
npm run dev:all      # web UI + WhatsApp bridge together
```

Open http://localhost:5173 and follow the in-app **Setup guide** (`/guide`).

---

## First-time setup, in order

### 1. Install the bridge's browser (one time only)
`whatsapp-web.js` drives a headless Chromium. If npm skipped its postinstall:

```bash
npx puppeteer browsers install chrome
```

### 2. Link WhatsApp
1. `npm run sidecar` (or use `npm run dev:all`)
2. Open **WhatsApp → Connect** — it detects the bridge automatically
3. Press **Link with QR**
4. On your phone: **Settings → Linked devices → Link a device** → scan
5. Page flips to **Linked and ready**

**You do not need WhatsApp open anywhere.** The bridge holds its own
connection. Scan once; the session is stored in `sidecar/.auth/` (gitignored).
Only the `npm run sidecar` process must stay alive while sending.

### 3. Add a Gemini key
1. Get a free key: https://aistudio.google.com/apikey
2. **AI → Gemini keys** → paste → **Verify & save**
3. Open the sidebar (right edge, or **⌘J**) and chat

---

## What was fixed this session

- **457 → 0 TypeScript errors.** The build was completely broken; three
  incompatible generations of code had been mixed together.
- **`typecheck` was lying.** It ran `tsc --noEmit` against a root tsconfig with
  `"files": []`, so it checked nothing and always passed. Now `tsc -b --force`.
- **Vite hard-failed** on `Could not resolve "../../../shared"`.
- **The UI rendered unstyled** — `.btn`, `.card`, `.badge`, `.input`, `.textarea`,
  `.skeleton`, `.tab-item`, `.ai-*` were referenced but never defined. Built the
  design system in `src/index.css`.
- **The app booted empty** (demo data only loaded via an action nothing called).
  Now seeds on genuine first run; real data always wins afterward.
- **~15 orphaned modules** were unreachable — now routed.
- **Vite crashed on `sidecar/.auth`** (EBUSY on a locked Chromium cache). Fixed
  with `server.fs.deny` plus moving the browser profile to the OS temp dir.
- **A stray `)` in `sidecar/server.cjs`** (line 31) made `npm run dev:all` — the
  documented entrypoint — die instantly. Now syntax-checked before every run.
- Bundle 1013 kB → 389 kB via chunk splitting.

## Text overlap: one real bug, one rule

Swept all 24 routes for horizontal spill, clipped text and page-level overflow,
then re-swept at 380 / 640 / 900 / 1280 / 1600 px (via same-origin iframes, so
media queries respond to the frame width).

**Exactly one genuine defect:** the dashboard overflowed by 4px. Grid items
default to `min-width: auto`, which resolves to min-content, so a `truncate`
label inside a card widened the whole grid track. Fixed with a single rule in
`src/index.css`:

```css
.grid > * { min-width: 0; }
```

Scoped to grid deliberately — flex children often need their intrinsic width,
and `min-w-0` remains the explicit opt-in there. Verified: 0 issues across 24
routes and 5 breakpoints, 0 console errors / unhandled rejections per route.

Two other reported hits (`/inventory` table, project tab strip) were **not**
bugs: both already sit in `overflow-x-auto` containers and `body.scrollWidth`
equals the viewport. Over-wide content inside a scroll container is correct.

## What was built

### Sign-in gates every feature

Google Sign-In through a popup, with a redirect fallback. The gate lives in one
place — `Shell()` returns the sign-in screen before any route mounts.

| Piece | Where |
| --- | --- |
| Auth state, uid, sign-in/out actions | `src/modules/auth/authContext.tsx` |
| Sign-in and unconfigured setup screens | `src/modules/auth/SignInScreen.tsx` |
| Firestore sync driver | `src/modules/auth/useCloudSync.ts` |
| What may be sent, and what a field may contain | `src/shared/services/firebase/syncPolicy.ts` |
| Firestore IO, batching, deletion reconciliation | `src/shared/services/firebase/sync.ts` |

Verified in a headless browser rather than assumed: before sign-in the DOM has no
navigation and `localStorage` is untouched, so no page can read store state that
has not been attributed to an account.

No offline bypass. A build with no `VITE_FIREBASE_*` config shows a setup screen
listing the variables, not a way around the gate.

### Per-account data

Two problems, two fixes.

**Local storage was one shared key.** `workos::v1` and `workos-wholesaler::v1`
meant a second operator signing in on the same machine inherited the first
operator's stock, contacts and audit log. Keys are now `…:u_<uid>`, resolved from
the signed-in account via `storageScope.ts`. Pre-sign-in data is adopted by the
first account to sign in; the unscoped original is left alone rather than deleted.

**Cloud sync is partitioned.** `partition()` decides what may be sent. The AI
provider key pool, the WhatsApp paired session and the local audit log never
leave the machine; everything else syncs under `users/{uid}/…`. It is a deny list
so a new secret-bearing field fails review instead of shipping to the cloud.

The partition is structural, so a second mechanism guards the same property: a
recursive credential scrub catches an `apiKey` nested inside a synced record.
Credential names are matched by tokenising rather than by regex — the first regex
both missed `authorization` and wrongly matched `monkey`.

Writes are local-first and debounced, with explicit deletion reconciliation so a
record removed on one device does not return from the other.

### Screenshot storage on local disk

Dropping object URLs in favour of real persistence. The pipeline is now
complete end to end: the renderer uploads bytes, the sidecar names and writes
the file.

| Piece | Where |
| --- | --- |
| Filename authority, magic-byte sniffing, sequence counter | `sidecar/uploads.cjs` |
| `POST /api/uploads` | `sidecar/uploadRoute.cjs` |
| Renderer client | `src/shared/services/uploads.ts` |
| UI states (saving / saved / failed + retry) | `src/modules/snapflow/Uploader.tsx` |

Filename format: `<uid10>_<given>_<family>_<YYYYMMDD>_<HHMMSS>_<seq3>.<ext>`
in UTC. The uid leads because display names are mutable, shared and unicode;
the extension comes from magic bytes and never from the client.

Two properties worth preserving:

- **The server owns the name.** The renderer sends bytes and accepts the name
  it is given. A client that can pick the extension can also pick `.exe`, and a
  client that can pick the sequence can overwrite an earlier screenshot.
- **Storage state is shown, not implied.** A thumbnail rendering says nothing
  about whether the write succeeded, so the uploader reports saving / saved /
  failed per image and blocks analysis while writes are in flight — clearing
  the list mid-write would strand a file on disk with nothing pointing at it.

### Tests

87 assertions across five suites, all wired into CI and `npm run test:all`.

| Script | Covers | Needs a server |
| --- | --- | --- |
| `test:uploads` | naming, unicode slugs, traversal, magic bytes, concurrent counters | no |
| `test:rules` | Firebase rule file invariants | no |
| `test:rules:negative` | that the rule validator actually rejects broken rules | no |
| `test:uploads:api` | real HTTP: body parsing, size ceilings, auth, what lands on disk | yes |
| `test:uploads:client` | that the renderer and route agree on the name split | yes |

The negative suite exists because a validator that only ever passes is
decoration. It mutates the real rule files into four realistic mistakes and
asserts each is caught — including the open RTDB root, which is the single most
dangerous mistake available since RTDB rules cascade and a permissive root
grants everything. A mutation that changes nothing counts as a failure, so a
silently-skipped case cannot hide.

### Publish readiness

`LICENSE` (MIT), `SECURITY.md`, `CONTRIBUTING.md`, and `.github/workflows/ci.yml`
running the same gates the developer runs locally.

- **Local backend** (`sidecar/server.cjs`) — the app is no longer just a page
  in a browser. Adds durable JSON storage on disk, plus consent-gated command
  execution so the operator never needs a terminal.
- **Settings page** (`/settings`) — backend status, storage browser,
  one-click commands, demo resets. Terminal access is off until granted and
  only `node`/`npm`/`git` can ever run.
- **WhatsApp bridge** — QR pairing, send, bulk send with throttling, inbound
  feed, session persistence.
- **Connect page** — live QR polling, live state, one-click unlink.
- **Campaign runner** — bulk bridge send, automatic fallback to `wa.me` links,
  dry-run, per-recipient logging.
- **Gemini assistant** — docked collapsible sidebar (⌘J), free-tier enforced in
  code, **automatic key rotation** on quota exhaustion.
- **Setup guide** (`/guide`) — full walkthrough with verification steps.
- Inventory BOM builder, audience, templates, message logs + CSV, automation
  rules with a live tester, OOS operator prompt queue.

---

## Known limitations (deliberate, not oversights)

### OAuth cannot be verified in this environment

The headless tab's `document.timeline` is frozen at frame one, so an interactive
sign-in cannot be completed here. The gate is verified — it renders, and nothing
loads behind it — but the round trip through Google needs one manual click-through.

### The sidecar still trusts the uid it is given

The renderer sends the real account uid, so the client has no reason to lie. That
is not the same as the sidecar verifying it. Closing it means the sidecar checking
a Google ID token and reading the uid from verified claims. Loopback binding is
the mitigation until then.

### AI keys are local but not encrypted

They stay on the machine, which is the instruction, and the sync partition
guarantees they are not uploaded. But they sit in `localStorage` as plaintext, so
anything that can read the profile can read them. The OS keychain via the main
process is the real answer and is not implemented.

### The upload uid is self-reported

`x-nexgpt-uid` on `POST /api/uploads` is validated and sanitised but not
derived from a verified session, so one operator cannot currently be *proven*
to be another. The sidecar binds to loopback, which is the current mitigation.
Once Firebase sign-in lands, `resolveOperatorUid()` becomes a one-line change
and the fallback disappears.

### Two stores coexist

`useWorkOSStore` and `useWorkOSWholesalerStore` both exist and overlap. Operator
identity lives only on the second, which is why the uploader reads it there.
Consolidating them is a real task, not a rename.

1. **Bulk send needs the bridge.** Without `npm run sidecar`, campaigns fall back
   to `wa.me` click-to-chat links where you tap send. Nothing fakes success.
2. **Gemini needs your own free key.** None ships with the app.
3. **"AI extraction" is a local rule engine** (`DemoAIProvider`), not a model. It
   powers MessMap and Radar offline and for free. The Gemini sidebar is separate
   and is a real model.
4. **Storage is localStorage.** Export before clearing site data.
5. **`whatsapp-web.js` uses an unofficial protocol** and can break when WhatsApp
   changes. It is the standard approach for this, but treat it as such — never
   message people who have not opted in, or your number can be banned.

---

## Key files

| Path | Purpose |
| --- | --- |
| `electron/main.cjs` | Desktop main process: spawns the backend, waits for health, opens the window |
| `electron/preload.cjs` | Sandboxed, read-only bridge (`contextIsolation` on, `nodeIntegration` off) |
| `sidecar/paths.cjs` | Resolves writable paths — project dir in dev, `%APPDATA%\NexGPT` when packaged |
| `scripts/guard-env.mjs` | Build-time guard: refuses secret-shaped names/values in `VITE_` vars |
| `scripts/scan-dist-secrets.mjs` | Post-build scan of `dist/` for key material |
| `scripts/verify-package.mjs` | Post-package scan of `release/` for env files, sessions, operator state |
| `scripts/make-icon.mjs` | Generates the 512×512 app icon from source values (no image dependency) |
| `sidecar/server.cjs` | Local backend: storage, consent-gated terminal, Supabase, WhatsApp, static frontend |
| `sidecar/supabase.cjs` | Server-side Supabase config + probe; the only reader of the service key |
| `src/modules/whatsapp/backend.ts` | Backend client — health, storage, terminal, supabase status |
| `src/modules/settings/SettingsPage.tsx` | Settings UI: backend, disk storage, terminal, Supabase |
| `src/shared/services/supabase/` | Browser client, env validation, types, connection probe |
| `src/vite-env.d.ts` | Vite ambient types incl. the `ImportMetaEnv` keys this app reads |
| `src/modules/whatsapp/bridge.ts` | Bridge client + capability probe |
| `src/modules/whatsapp/transport.ts` | Socket vs click-to-chat resolution |
| `src/modules/ai/utils/geminiClient.ts` | Gemini REST client, free-tier guard, key rotation |
| `src/store/geminiKeyStore.ts` | Key pool with exhaustion tracking |
| `src/shared/components/ai/GeminiSidebar.tsx` | Docked assistant |
| `src/shared/store/useWorkOSStore.ts` | Project domain store |
| `src/store/workosStore.ts` | Textile domain store |
| `src/shared/types/domain.ts` | Canonical type model |
| `src/index.css` | Design system + the `.grid > * { min-width: 0 }` overlap guard |
| `tailwind.config.js` | Inverted colour ramps, radius steps, glass shadows, aurora |
| `.env.example` | Env template; `.env.local` is git-ignored |

## Conventions worth keeping

- Import from `@/shared`, not individual files.
- `src/shared/types.ts` intentionally shadows the sibling `types/` directory.
  **Do not add a `types/index.ts` barrel** — resolution prefers the file, so it
  would become dead code.
- Both domain slices persist independently and hydrate on first run.
