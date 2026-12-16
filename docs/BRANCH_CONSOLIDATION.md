# Branch consolidation note — `nexgpt-operations-v0.3.0`

Added 2026-12-16 at the owner's request to wrap up the long-standing divergence
between this repository's `main` line and the workspace reference implementation.

## State

- `main` (this line, tip tracked in git history) is canonical: Node sidecar,
  Firebase sync, official WhatsApp adapter work, and the script test suite.
- Branch `nexgpt-operations-v0.3.0` (tip `947d2b7`, preserved on GitHub) is the
  local reference implementation: Electron desktop app + installable PWA,
  local JSON/localStorage persistence, approval gates with dual control,
  append-only evidence timeline, deterministic offline AI drafts, and validated
  backup/restore. It was verified on its own line (typecheck, lint, 34/34 tests,
  production build).
- The two histories are **unrelated** (no merge base). GitHub rejects pull
  requests between unrelated histories, and a wholesale
  `--allow-unrelated-histories` merge would conflict across ~289 files and risk
  regressing the sidecar line. Neither was done.

## Decision

Keep `main` canonical. Treat `nexgpt-operations-v0.3.0` as the port source, not
a merge candidate. Port these pieces onto `main` incrementally, each with tests:

1. Operations-console UI polish: design tokens in `src/styles.css`, approval
   decision cards (tier badges, dual-control explanations, per-button disabled
   reasons), evidence timeline filters, inline validation and empty states.
2. PWA offline shell (`public/manifest.webmanifest`, service worker caching the
   shell only, never records) if product direction still wants installability.
3. The synthetic pilot acceptance harness (`tests/pilot.acceptance.test.ts`)
   alongside the existing pilot scripts.

## Status

- Branch preserved on GitHub at `947d2b7`; local workspace copy aligned to
  `origin/main`.
- No code from the branch exists on `main` yet beyond this note. Porting is
  tracked as future work, one verified commit at a time.
