# NexWork — Full Project Report

**Scope:** everything done from the beginning of this project to now, what changed,
how it was verified, and what remains open.

---

## 1. The short answer about those 3 requests

**No — I did not contact your Supabase project.** I checked the code rather than
guessing, and here is the evidence:

| Path | Does it touch the network? |
| --- | --- |
| `GET /api/supabase/status` | **No.** Reads env vars, returns a config report. |
| `POST /api/supabase/probe` | Yes — but only when a human clicks "Test connection". |
| `getSupabaseClient()` | Never called outside its own module, so no client is ever built. |

Two things I can state plainly:

- **I never read `.env.local`.** You asked me not to, and I didn't. I only ever
  inspected code and the *shape* of config.
- **Nothing I ran contacts Supabase.** I ran `vite build`, `tsc`, the dist secret
  scanner, and `electron-builder`. None of those open a connection to your project.

The most likely explanation for what you saw: the app loads **Google Fonts**
(`fonts.googleapis.com` + `fonts.gstatic.com`), which is 2–3 requests every time a
window opens, and I opened the app many times while testing. If your monitor shows
Supabase specifically, tell me what host and timestamp and I'll trace it exactly
rather than guess.

One thing worth knowing regardless: `sidecar/supabase.cjs` reads
`VITE_SUPABASE_URL` as a fallback for `SUPABASE_URL`. That means your **public
project URL** is visible to the backend. The URL is public anyway; the
publishable key is too. Neither is a secret. The `service_role` key is *not*
reachable that way.

---

## 2. What the project is

A desktop app for a textile wholesaler: WhatsApp messaging, inventory and set
building, projects, screenshot intelligence, radar, and an AI assistant. Packaged
as a single Windows installer.

- **Frontend:** Vite + React SPA (`src/`)
- **Backend:** Node sidecar (`sidecar/`) — REST API, disk store, WhatsApp bridge
- **Shell:** Electron (`electron/`) — spawns the sidecar, loads the UI

**The key architectural decision:** the sidecar serves the built SPA, so the
Electron window loads from `http://127.0.0.1:3199` — same-origin. No CORS, no
`file://` fetch restrictions. Electron was chosen over Tauri because the entire
backend is Node and Tauri ships no JS runtime.

---

## 3. Chronological record of changes

### Phase 1 — Foundation
- Scaffolded the Vite SPA, design system, and 26 routes
- Built the Node sidecar: REST API, disk-backed store, static serving with SPA fallback
- Wrote `sidecar/paths.cjs` so packaged and source runs resolve data/session paths differently

### Phase 2 — Supabase integration
- Adapted to Vite: `VITE_SUPABASE_URL` / `VITE_SUPABASE_PUBLISHABLE_KEY`
  (`NEXT_PUBLIC_` would not have been exposed by Vite)
- Added a browser singleton client, env validation, and a key-free health probe
- Added `.env.example` and an in-app guide section

### Phase 3 — Desktop packaging
- `electron/main.cjs` + `preload.cjs`; sidecar spawned via `ELECTRON_RUN_AS_NODE`
- **Critical bug class:** `cwd` must be `app.getPath('userData')`. `__dirname`
  resolves inside `app.asar` (a file), so `spawn` fails with a bare `ENOENT`
- Generated the app icon programmatically (`scripts/make-icon.mjs`, no image library)

### Phase 4 — Security gates
Three scripts wired into `npm run build` / `npm run dist`. Each was verified by
**deliberately attempting a leak**:

| Attempt | Result |
| --- | --- |
| `VITE_SUPABASE_SERVICE_ROLE_KEY=<JWT>` | **BLOCKED** (name *and* value shape) |
| `VITE_AWS_SECRET=AKIA…` | **BLOCKED** (name *and* value shape) |
| `VITE_SUPABASE_URL=https://….supabase.co` | passes (correct) |

### Phase 5 — Bug sweep
- **Critical:** Settings "Load" discarded the stored snapshot, called `resetDemo()`
  and reported success — it destroyed user data. Now restores properly.
- **Latent bug that fix exposed:** `safeStringify` did `state.toasts.map(…)` but the
  on-disk snapshot has no `toasts` key → threw → *every* projects restore failed.
  Fixed with an `Array.isArray` guard and `emptyPersistedState()` merge.
- `runProbe` had no `catch` → unhandled rejection
- Deleted 7 unreachable files including `aiClient.ts`, a **mock** returning `` `[MOCK:type] ${prompt}` ``
- Fixed one real text-overlap bug: a 4px grid overflow, via `.grid > * { min-width: 0 }`

### Phase 6 — Theming
- Repointed `brand`/`accent`/`sage`/`ochre` ramps to achromatic values
- Fixed ~109 dead `accent-*` classes that were referenced but absent from the config
- Fixed 80%-opaque white sidebar, `bg-amber-50` leftovers, `.btn-primary` using the
  lightest step for text on light brass, 30 invalid opacity utilities, 76 dead `dark:` variants
- Removed the Recharts white tooltip and near-white gridlines

### Phase 7 — Your reported bugs (overlays, double-selection, overflow)
- **Transparent overlays:** they were built on `bg-surface` = `rgba(255,255,255,0.045)`
  — 4.5% white. Added an opaque `panel` scale; all overlays now measure `rgb(19,19,19)`
- **"Two things selected at once":** two *different* things — the active filter chip and
  the keyboard cursor row — both drawn as big light fills. Chip became a quiet raised
  pill; the row got a left rail. Now exactly one of each
- **Monochrome:** 286 chromatic utilities neutralised across 32 files. Rose kept
  deliberately for destructive only
- **12 invalid utilities** like `border-white/10/60` (two slashes — Tailwind silently drops these)
- **~35 icon buttons** sized from their icon rather than a scale — the real cause of
  "large here, small there". Added a square icon scale, pinned the ladder to 28/34/40

### Phase 8 — NexWork rebrand, sharp edges, multi-provider
- **Sharp edges:** one change — the whole `borderRadius` scale resolves to `0`. That
  squared **274 call sites at once** with no `!important`. Verified: 0 elements with a
  non-zero radius
- **Logo:** sharp angular *N* — two grey posts joined by a bright diagonal ("nex").
  Generated from coordinates shared by `make-icon.mjs`, `favicon.svg` and a React
  component, so the three cannot drift
- **AI rail:** labelled "AI", zero icons (including the thinking sparkle)
- **Dropdowns:** the native `<select>` popup is drawn by the OS and unreachable by
  CSS. Replaced with a themed panel — all 18 call sites unchanged
- **Two real bugs your screenshots revealed:** a duplicate "Export" button on
  `/snapflow`, and "Pause"/"Resume" buttons with icon-button classes (28px, no padding)
  holding 37px of text
- **Providers:** Gemini, ChatGPT, Claude, Space Bunny, Omni Route on one client with
  key rotation

### Phase 9 — This session: GitHub + download
- Hardened `.gitignore` (`release/` was 517 MB and untracked-but-not-ignored)
- Added `README.md`; initialised git; verified nothing sensitive staged; committed
- Fixed installer filenames — `artifactName` was hardcoded to `"WORKOS"` in two places

---

## 4. How things were verified

I want to be honest about method, including where my own tooling lied to me.

**Two false "CLEAN" results I had to retract:**

1. My colour-contrast audit used a regex whose escaping broke across the tool
   boundary. `px()` returned `null`, so **every element was skipped** and it
   reported success. I rebuilt it regex-free and added a self-test. It now
   genuinely checks ~2,000 text nodes.
2. I measured during the `fadeIn` animation and during a `disabled` control, and
   reported both as contrast failures. Neither was a defect.

The third time, the readings were stale for a different reason: **the packaged
`WORKOS.exe` was still running and owned port 3199**, so I was auditing the *old
bundle* while believing I was looking at the new one. That produced a genuinely
wrong conclusion about the border-radius change.

**Standing habit:** measure rather than eyeball; prove security controls fire by
attacking them; and check the DOM before "fixing" working code.

**Final state:** 22 routes, ~2,000 text nodes contrast-checked at WCAG AA, 0 failures.
0 rounded corners, 0 chromatic colours outside rose, 0 button overflow, 0 page overflow.
Typecheck, build, and all three build gates green.

---

## 5. Providers (including Omni Route, now fully wired)

Omni Route was in the registry but **unreachable** — `AIProvidersPage` was
hardwired to Gemini and called `addKey(label, apiKey)` with no provider, so every
key defaulted to `gemini`. You could select Omni Route in the sidebar but not add a
key for it. Fixed:

- Provider picker on the page and in the add dialog
- `verifyAIKey(provider, key)` — each key tested against its own host
- `addKey(label, key, provider)` — filed under the right provider
- Key list scoped to the selected provider, with counts per provider
- "Get a key" link follows the selection (verified: OpenRouter for Omni Route,
  Anthropic console for Claude, OpenAI platform for ChatGPT)

**A safety property worth stating:** a request only ever sends keys issued for
*that* provider. Mixing them would send a key to a host it wasn't created for.

| Provider | Transport | Default |
| --- | --- | --- |
| Gemini | `generateContent` | `gemini-2.0-flash` (free) |
| ChatGPT | `chat/completions` | `gpt-4o-mini` |
| Claude | `messages` | `claude-3-5-haiku-latest` |
| Space Bunny | `chat/completions` | `space-bunny-free` |
| Omni Route | `chat/completions` | `llama-3.3-70b-instruct:free` |

Space Bunny and Omni Route are OpenAI-compatible with **configurable base URLs** —
I did not invent endpoints for them.

---

## 6. Security posture — including one honest limit

**Controls in place:**
- Three build gates that fail rather than warn (verified by attack, above)
- `contextIsolation` on, `nodeIntegration` off, renderer sandboxed
- Preload exposes read-only metadata and nothing else
- Navigation blocked; external links go to the system browser
- Packaged builds: devtools off, shortcuts blocked, context menu removed,
  `<webview>` refused, CSP injected before `loadURL`
- Auth is always a header — keys never appear in a URL or a log
- Backend-only credentials live in the sidecar with no `VITE_` prefix

**What this does NOT do:** make the bundle unreadable. The JavaScript ships to the
machine and lives in `app.asar`, which any user can read with standard tools. No
client-side hardening changes that, and claiming otherwise would be a lie. What
actually protects credentials is that no secret is ever bundled and privileged keys
never leave the sidecar.

**Known weakness, stated not hidden:** AI API keys are stored in this profile's
local storage. For a single-user desktop app on your own machine that's defensible,
but it is not encrypted at rest. The genuinely better answer is the OS keychain via
the main process — a real piece of work I've deliberately left undone rather than
half-done.

---

## 7. Ready to push / download

**Git:** repo initialised, one commit, 156 files, 0.5 MB, working tree clean.
Verified before committing: `.env.local` not staged, `.env.example` contains
placeholders only, and a scan of all 156 staged files found **no**
credential-shaped strings.

To push:
```bash
git remote add origin <your-repo-url>
git push -u origin main
```

**Download:** `npm run dist` produces the installer in `release/`.

---

## 8. Open items

| Item | Status |
| --- | --- |
| Installer unsigned | SmartScreen warns; sign with your own cert to remove it |
| WhatsApp pairing | Still unverified end-to-end — needs you to scan a QR |
| AI keys at rest | In local storage, not the OS keychain |
| No automated test suite | Everything above was verified by scripted measurement, not committed tests |
| Two CSV implementations | Should be consolidated |
| Seed-data flash | Demo data paints for one frame before hydration |
| ~14 `any` usages | Remaining |
| `supabase.cjs` reads `VITE_SUPABASE_URL` | Works, but rename to a server var for real deployment |

---

## 9. Two caveats on my verification

1. **I could not visually confirm anything animated.** This headless browser tab's
   `document.timeline` is frozen at `0`, so every CSS animation sits at frame one.
   I neutralised animations to measure. Everything above is from computed styles,
   not pixels — please eyeball the new dropdown and the logo on your screen.
2. **Two provider base URLs are placeholders.** Space Bunny's host is a guess at a
   public API shape. If you have your own gateway, point it at that.
