# NexGPT as a Business Operations Assistant — MVP

This document describes what was built in the business-assistant transformation,
what each feature reads, what it deliberately does not do, and the evidence
that supports each claim.

---

## 1. MVP scope

| Phase | Delivered | Module |
|-------|-----------|--------|
| 1 — Business overview | Real figures for outstanding work, inventory alerts, pending communications, operational summaries, recent completions, and AI insights paired with supporting records | `src/modules/business/overviewSelectors.ts`, `BusinessOverviewPanel.tsx` |
| 2 — Workflow builder | Typed definitions, input validation, ordered steps, AI step injection, human approval, history, retry, cancellation, structured errors | `src/modules/business/workflows.ts`, `WorkflowsPanel.tsx` |
| 3 — Action permissions | Four-tier central registry, explicit approval for consequential actions, fail-closed defaults, hash-chained activity history | `src/modules/business/permissions.ts` |
| 4 — WhatsApp official API | Meta Cloud API adapter with template-only sends, idempotency, server-side rate limit, dry-run, webhook delivery status, no token in the renderer | `sidecar/whatsappOfficial.cjs`, `src/modules/whatsapp/official.ts`, `OfficialMessagingPage.tsx` |
| 5 — Release hardening | Port documentation corrected, all suites green, push attempted (see status) | `README.md` |

The existing app was **extended, not replaced**. All 13 original modules, ~40
routes, Firebase auth/rules/sync, the AI key pool, inventory, projects, timeline,
blockers, and the legacy WhatsApp bridge are intact.

---

## 2. Data provenance — no fabricated metrics

Every figure in the business overview is a pure function of real store slices.

| Figure | Source | Record ids? |
|--------|--------|-------------|
| Open tasks / blockers / findings | `useWorkOSStore` tasks, blockers, findings | Yes — `recordIds` on every figure |
| Inventory alerts | `useWorkOSWholesalerStore.stockItems` where `active && qty <= minQty` | Yes — `stockItemId` |
| Pending communications | `whatsappMessageLogs`: latest inbound per phone with no later outbound | Yes — message id |
| Operational summaries | tasks (completion %), campaigns (completed), message log count | Derived, counted from records |
| Recently completed | done tasks, resolved blockers, completed campaigns, snapshots — by recorded timestamp | Yes — entity id |
| AI insights | stored insights + counts of tasks/blockers/findings/decisions for their project | Flagged `hasSupportingRecords` |
| **Sales** | **No ledger exists** | **Explicitly `available: false` with a reason** |

The overview cannot display a revenue, order, or sales figure because no such
record exists in the application. It says so instead of inventing one. The test
`test-business-overview.mjs` asserts that no revenue-like field can appear.

---

## 3. Approval model

Actions are classified once, centrally:

| Tier | Meaning | Examples | Approval |
|------|---------|----------|----------|
| 1 | Read-only | view overview, inventory, messages | None |
| 2 | Draft creation | create project, draft campaign, create template | None |
| 3 | Reversible change | update task, adjust stock, toggle consent, retry workflow | None, but logged |
| 4 | External / consequential | send campaign, link/unlink WhatsApp, approve AI action, configure integration | **Explicit human approval required** |

Unknown actions are **tier 4** — an unregistered action cannot skip approval
by being forgotten. The workflow engine calls `checkAction` before any action
step; the official adapter enforces approval again server-side. Approval is a
recorded decision in a hash-chained activity log, not a transient dialog.

The activity chain is **tamper-evident, not tamper-proof**: any edit to an entry
breaks the chain and `verifyChain` reports the index. A local-first app has no
server-held signing key, so a determined actor with disk access could recompute
the chain. This is stated honestly rather than overclaimed.

---

## 4. WhatsApp — supported interfaces only

The official adapter uses Meta's Graph API (`/v{version}/{phoneId}/messages`)
with template messages only. It does **not** use whatsapp-web.js and does not
automate a WhatsApp Web session. The legacy bridge remains in the codebase for
existing local use but is labelled deprecated and is not used by any new send
path.

| Requirement | Implementation |
|-------------|----------------|
| Contact opt-in / opt-out | `AudienceContact.optedIn` (default false) + `optedOutAt`; checked at campaign runner, transport, and bridge |
| Template management | `GET /api/whatsapp-official/templates` lists Meta-approved templates; only `APPROVED` ones are offered |
| Message previews | `preview()` renders template components with supplied values; dry-run uses the same renderer |
| Rate limits | `MIN_SEND_INTERVAL_MS = 1000` enforced server-side, not caller-controlled |
| Dry-run | Returns a preview, makes **no** Graph API call |
| Delivery status | Webhook parses Meta `messages` status events; `applyDeliveryEvents` merges by message id |
| Idempotency | `Idempotency-Key` header plus a TTL cache; a repeated key returns the original result without a second API call |
| Account / permission isolation | Token is server env only (`WA_ACCESS_TOKEN`, never `VITE_`); send requires approval twice; per-account storage scoping unchanged |
| Platform restrictions | Template-only sends; the adapter refuses free-form messages and invalid recipients; no ban-evasion techniques |

---

## 5. Integration matrix

| Integration | Direction | Auth | Live-tested? | Notes |
|-------------|-----------|------|--------------|-------|
| Firebase Auth (Google) | Browser → Google | OAuth popup | No — provider confirmed enabled, click-through needs a human | `check:auth` proves enablement with controls |
| Firestore | Renderer → Firebase | Per-account `isOwner(uid)` rules | No — needs two accounts | Rules validated + negative-tested |
| RTDB | Sidecar/backend | `auth.uid === $uid` | No | Regional URL validated |
| Meta WhatsApp Cloud API | Sidecar → graph.facebook.com | `WA_ACCESS_TOKEN` (server env) | No — adapter tested with mocked fetch | Needs real Meta credentials |
| WhatsApp webhook | Meta → sidecar | `WA_WEBHOOK_VERIFY_TOKEN` | No | Handshake + event parsing tested |
| AI providers (5) | Renderer → provider APIs | Electron safeStorage when available; localStorage fallback in browser or when the OS keyring is unavailable | No — logic tested | Keys never synced |
| Local disk store | Sidecar → JSON files | Loopback + CORS gate | Yes | File-guard tested |
| OS keychain | Renderer → Electron IPC | `assertTrustedSender` | Yes | 6 handlers tested |

---

## 6. Test report

| Suite group | Coverage | Status |
|-------------|----------|--------|
| `test:business` (32) | Overview figures, record provenance, no fabricated sales, scoping | Green |
| `test:permissions` (24) | Four tiers, fail-closed default, chain integrity, two tamper cases | Green |
| `test:workflows` (26) | Validation, ordered execution, approval gate, retry, cancel, history | Green |
| `test:wa:official` (33) | Config secrecy, webhook token, approval, idempotency, dry-run, rate limit, delivery events | Green |
| `test:backup` (9) + `test:pilot` (14) | Valid/malformed restore, synthetic inventory-to-draft workflow, no-send dry run | Green |
| Remaining suites | Auth, rules, sync policy, AI keys, uploads/API, Electron, storage scope, scanners, tabs, render, a11y, file guard, etc. | All green |
| **Total** | **31 suites in `npm run test:all`** | **Exit 0** |

`npm run build` completes with a clean dist scan and `tsc --noEmit` passes. The build still reports a 758 kB Firebase chunk, a Vite CJS API deprecation, and a PostCSS module-type warning; these do not fail the build.
Tests are self-proving: negative tests and invariant assertions prove each
check can fail. Three of my own test fixtures were wrong during development
and the tests caught them — the intended behaviour.

---

## 7. Features deliberately deferred

| Deferred | Why |
|----------|-----|
| Real sales / revenue metrics | No order or payment ledger exists anywhere in this app. Building a fake one would violate "no fabricated metrics". |
| Autonomous unattended AI actions | Tier 4 approval is mandatory by design; workflows advance under operator control. |
| Free-form WhatsApp sends | The Business Platform requires approved templates; the adapter refuses anything else. |
| Real Meta delivery status in the UI log end-to-end | Webhook parsing works and is tested, but no live Meta account was available to receive events. |
| Removing whatsapp-web.js | Existing users may depend on the legacy bridge. It is deprecated, not deleted, pending a live migration. |
| Human approvals stored server-side | Local-first app has no server; the chain is tamper-evident but not non-repudiable. |
| Two-account Firestore isolation test | Needs two real Google accounts and two browsers. |
| WhatsApp delivery to a real phone | Needs a linked account and a recipient. |
| WDAC / code-signing resolution | Needs the machine's CodeIntegrity event and possibly a purchased certificate. |
| Actual AI processing in workflows | Engine injects `aiRunner`; the UI currently uses a labelled deterministic stand-in. Provider-backed execution is not wired into workflow runs. |

---

## 8. Release status

- `npm test`: 25 suites green, exit 0
- `npm run build`: clean, dist scan clean
- `tsc --noEmit`: clean
- Tree: clean
- Git: **two commits unpushed** (`6a118f9`, `71f6cfc`) plus the Phase 4/5 commit — push blocked by GitHub email verification for `s.shivang.jindal@fsksurat.in`
- Port docs corrected to 5174

Once the email is verified at github.com/settings/emails, run `git push origin main`.

### Continuation verification (2026-12-05)

This addendum supersedes the snapshot above where it differs:

- `npm run test:all`: 31 suites passed, exit 0, including backup/restore, synthetic pilot, uploads API, auth enforcement, and official WhatsApp adapter checks.
- `npm run build`: passed; production environment guard and dist secret scan passed, and TypeScript completed without errors. Vite reported a 758 kB Firebase chunk, a CJS API deprecation, and a PostCSS module-type warning.
- The working tree is not clean: the Phase 4/5 work is three commits ahead of `origin/main`, with additional backup/pilot and Windows storage hardening changes uncommitted.
- Push was not completed. Local `gh auth status` reports an invalid token. Restore GitHub authentication, review the pending working-tree diff, then push the intended commits.
- `WorkflowsPanel` reports accurately that workflow-based WhatsApp sending is not connected; approved template sends are available through the Official Messaging page.
