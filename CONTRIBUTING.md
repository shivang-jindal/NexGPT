# Contributing

Thanks for helping. This is a small codebase with a lot of security-relevant
decisions in it, so the notes below are mostly about *how to change things
safely* rather than style.

## Getting set up

```bash
npm install
Copy-Item .env.example .env.local     # PowerShell
```

```bash
npm run dev          # Vite dev server
npm run sidecar      # backend on :3199
```

## Before you push

```bash
npm run typecheck
npm run test         # naming, sniffing, sequencing
npm run build        # runs the env guard and the dist secret scan
```

`npm run dist` additionally runs the package verification gate.

## The three build gates

These are not style checks. They **fail the build** rather than warn, and each was
verified by deliberately attempting a leak:

| Gate | When it runs | What it stops |
| --- | --- | --- |
| `guard:env` | start of `build` / `dist` | A secret-shaped name or value in a `VITE_` variable |
| `scan:dist` | end of `build` | Credential material in the bundle |
| `verify:package` | end of `dist` | Env files, sessions, operator state in the package |

If one of these fails, the correct response is to fix what you changed — not to
widen the allow-list. The allow-list exists for values that are genuinely public
(the Firebase web config key, the Supabase publishable key), and every entry in
it is a deliberate decision.

## Conventions worth knowing

- **Sharp geometry only.** Every `borderRadius` step resolves to `0` in
  `tailwind.config.js`. Do not reintroduce rounded corners per call site.
- **Severity is weight, not hue.** Badges and chips differentiate by fill level
  and text brightness. Red is reserved for genuinely destructive actions.
- **Naming authority lives in the sidecar.** `sidecar/uploads.cjs` builds
  filenames; the renderer uploads bytes and receives the name it was given. If the
  client computed the name it could choose its own extension and sequence.
- **Never trust the client.** Extension comes from magic-byte sniffing, size
  limits are enforced per route, and uid headers are validated even though they
  are currently self-reported.

## Tests

`scripts/test-uploads.mjs` is pure logic — filename format, unicode slugs, path
traversal, magic bytes, concurrent counters. Run it without a server.

`scripts/test-upload-endpoint.mjs` needs the sidecar running and exercises the
real HTTP surface: body parsing, the 12 MB ceiling versus the app-wide 2 MB JSON
limit, and what lands on disk.

Both are wired into CI.

## Firebase rules

`firestore.rules` and `database.rules.json` are validated in CI. Two properties
must not change:

1. **RTDB rules cascade and do not filter.** The root stays `false`, or every
   per-user grant below it is decorative.
2. **Firestore keeps its deny-by-default block.** Without it, a collection added
   later is public.

One operator per account: ownership is the **path** (`users/{uid}/...`), never a
field, because a field can be forgotten and the failure is silent.

## Pull requests

Keep them focused. If you change security-relevant code, say so in the description
and explain what you verified — a measured result is worth much more than a claim
that it looks right.
