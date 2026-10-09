# Firebase rules — what goes where, and why

## Also set this, in the repo .env.local

```bash
# Server-side. Switching this on makes the backend verify Firebase ID tokens, so
# the upload namespace comes from a proven identity instead of a client header.
FIREBASE_PROJECT_ID=nexworkgpt
```

Separate from `VITE_FIREBASE_PROJECT_ID` on purpose; see `.env.example`. Rebuild
after editing, because `import.meta.env` is inlined at build time.

Two rule languages, two separate consoles. **Setting Firestore rules does
nothing for RTDB**, and the failure mode is dangerous: RTDB ships with test-mode
rules that grant the entire database to the world.

Files:

| File | Applies to |
|---|---|
| `firestore.rules` | Firestore / Cloud Firestore |
| `database.rules.json` | Realtime Database |
| `firebase.json` | Which file deploys to which product |

---

## Tenancy: one operator per account

Every document lives under the owner's uid, so ownership is the **path**, not a
field:

```
users/{uid}/projects/{projectId}
users/{uid}/tasks/{taskId}
users/{uid}/counters/{counterId}
users/{uid}/presence/...
```

A field-based `ownerId` can be forgotten on insert or clobbered by a buggy patch,
and the failure is silent. A path cannot.

---

## The four things people get wrong

**1. RTDB rules cascade and do not filter.**
A `.read: true` anywhere above a node grants that entire subtree — a child rule
cannot revoke it. This is why both rule files end with a root `false`. Without
it, every per-user grant below is decorative.

**2. Firestore and RTDB rules are configured independently.**
Publishing Firestore rules leaves RTDB fully open.

**3. The default catch-all must stay `false`.**
The last `match /{document=**}` block in `firestore.rules` denies everything
unmatched. A collection added next month is therefore private by default instead
of public.

**4. Counters cannot move backwards.**
`firestore.rules` constrains `users/{uid}/counters/{id}` to `n == resource.n + 1`.
Without that, a buggy client could reset every sequence number and cause filename
collisions.

---

## Deploying

**Option A — console (simplest).**
Open Realtime Database → **Rules**, paste `database.rules.json` verbatim.
Open Firestore → **Rules**, paste `firestore.rules` verbatim.

`database.rules.json` is strictly valid JSON with no comment keys, because
Firebase rejects unknown keys.

**Option B — CLI (repeatable, reviewable).**

```bash
npm install -g firebase-tools
firebase login
firebase use --add            # pick project id: nexworkgpt
firebase deploy --only firestore:rules,database
```

`firebase.json` at the repo root maps each product to its rules file.

---

## Test them before trusting them

The Rules playground is in both consoles. These four cases must all behave:

| # | Request | Expected |
|---|---|---|
| 1 | Signed in as A, read `users/A/projects/x` | **allow** |
| 2 | Signed in as A, read `users/B/projects/x` | **deny** |
| 3 | Anonymous, read anything | **deny** |
| 4 | Signed in as A, set counter `n` to `n + 1` | **allow** |

Case 2 is the one that matters. If it allows, the tenancy model is broken.

---

## What the rules do not protect

The Firebase **web config** (`apiKey`, `authDomain`, `projectId`, …) ships inside
every client app by design. It identifies the project; it authorises nothing.
Someone who steals it still reads nothing, because every rule requires an
`auth.uid` that matches the path.

The credential that *would* be catastrophic is the **Firebase Admin SDK service
account**, which bypasses these rules entirely. It is never used in the renderer.
`scripts/guard-env.mjs` fails the build if anything resembling it appears in a
`VITE_` variable.

---

## Screenshots are not in Firestore or RTDB

Screenshots go to the **local disk store** via the sidecar. Two reasons:

- Firestore documents cap at 1 MiB; your screenshots are up to 10 MB.
- Firestore charges per document read, and re-downloading images on every sync
  would dominate the bill.

Firestore holds the metadata (the filename, the capture record); the sidecar
holds the bytes. The two are joined by the filename.
