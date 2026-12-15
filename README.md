# NexGPT Operations — reference implementation

A **runnable, local-first desktop application** for the smallest useful NexGPT workflow described
in `07-documentation/SOFTWARE_PRODUCT_1.md`. It ships with an Electron shell, context-isolated
preload bridge, JSON-file persistence in the OS user-data folder, no credentials, no hidden
network calls, and an offline deterministic AI demo provider. It is also an installable PWA with
an offline shell cache, and a plain browser fallback with `localStorage` is supported for quick
reviews.

This is **not** a production release and **not** an official WhatsApp product. It is the working
counterpart to the portfolio documents: the documents state the gates; this code demonstrates the
workflow under those gates.

## Run it

Desktop application (file-backed persistence in the OS user-data folder):

```bash
npm install
npm run start:desktop     # builds, then opens the Electron window
```

Browser fallback (localStorage):

```bash
npm install
npm run dev              # open the printed local URL
```

Build an installer / portable app (unsigned; signing is a separate release gate):

```bash
npm run pack:desktop     # Windows NSIS installer + portable exe in release/
npm run pack:dir         # unpacked directory, no installer
```

Packaging icons are generated deterministically from the same design as the PWA icon. If you
change the icon source, regenerate them with `npm run generate:icons`.

## Verify it

```bash
npm run verify     # typecheck + 34 tests + production build + dist secret scan
npm run test:pilot # the synthetic cross-domain acceptance harness (14 checks)
```

Installable browser app (PWA): serve the production build (`npm run build && npm run preview`)
and use the browser's **Install app** action. The service worker caches the shell only — never
application records.

## What works today

- Create a workspace with least-privilege roles (owner, co-owner, salesperson, stock operator).
- Capture a message, screenshot metadata or low-stock event; turn it into an owned task.
- Automatic, de-duplicated **exception detection** for items at or below reorder level.
- **Approval gates**: sending a message or adjusting stock cannot happen without approval;
  deleting a record requires two distinct approvers (dual control).
- **Append-only evidence timeline** with before/after snapshots and source labels.
- **Draft replies** with a deterministic, offline AI provider that shows its inputs, provider,
  model and confidence. Consequential actions are never auto-sent.
- **Resolved approvals**: a request becomes approved, then executed; it cannot be re-approved or
  re-executed, and an approved request stays visible until it is executed.
- **Dual-controlled settings**: only the owner can propose a policy or network change, and every
  policy change itself needs two approvals. Each request freezes the tier it was made under, so a
  later downgrade cannot bypass it.
- **Idempotent, retry-safe delivery**: concurrent sends reach a provider once, the same key cannot
  send twice, and a transient failure does not burn the key.
- **Validated backup/restore** with a dry-run diff, checksum, version check, preserved audit trail,
  and rejection of malformed snapshots without touching live data.
- **Local-only mode** by default: opt-in is required before any provider that may use the network
  is allowed to run, and blocked attempts are counted and surfaced.
- **Persistent failure safety**: a storage write failure never commits in-memory state; IDs are
  never reused after deletion; payloads are snapshotted so they cannot be tampered with after approval.
- Export/delete workflow, demo-data reset, and a security/limits notice in the UI.

## Architecture

```
src/core/     domain types, validation, persistence (browser + desktop), store, approval,
              audit, messaging adapters, AI abstraction, backup/restore, service orchestration
src/state/    Zustand binding between the core and React
src/ui/       React views and components
electron/     Electron main process and context-isolated preload bridge
public/       PWA manifest, icon and offline shell service worker
tests/        unit tests, regression suite + synthetic pilot acceptance harness
scripts/      release secret scanner
```

## Limits (kept visible in the app)

- No accounting guarantees, no ERP parity, no autonomous sending, no guaranteed AI verdict.
- Browser mode uses localStorage; desktop mode uses a JSON file in the OS user-data folder. The
  documents still require a customer restore drill before a real pilot.
- The Electron build is unsigned; signing, notarisation, auto-update metadata and an independent
  security review are separate release gates.
- Provider adapters are boundaries only: a live Meta WhatsApp adapter and Firebase rules are not
  configured here and are not claimed to work.

See `07-documentation/SOFTWARE_PRODUCT_1.md` and
`06-validation-pilots/pilot-programs/NEXGPT_PILOT_ACCEPTANCE.md` for the commercial and pilot gates.
