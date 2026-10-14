# Manual verification checklist

Everything here needs a real Google account, a real phone, or a real machine policy. None of
it can be automated, and none of it should be claimed as verified until a person has done
it. This file exists so the gaps are written down rather than remembered.

Each item states the exact observation that decides it — not "check that it works".

---

## 1. Google sign-in — enabled, but the click-through is unverified

**Status: needs a human.**
Check (manual): `npm run check:auth` — confirms the provider is enabled. It is manual
rather than CI coverage because it reaches Google over the network, and a suite that
depends on a third party being reachable is a suite that goes red for reasons that have
nothing to do with this code.
What is not automated is completing the sign-in: an automated browser has no Google
session, so the handshake can be observed up to the consent screen and no further.

Verified from the API rather than by reading a response and guessing at it. Asking Identity
Toolkit to build an auth URI for the Google provider:

    POST identitytoolkit.googleapis.com/v1/accounts:createAuthUri?key=…
      { "providerId": "google.com", "continueUri": "http://localhost:5173/__/auth/handler" }

    HTTP 200
    { "authUri": "https://accounts.google.com/o/oauth2/auth?…
                 client_id=68849034474-qkqd8k24urbngt1c0cbuu64p2u9mgkko.apps.googleusercontent.com
                 &redirect_uri=http://localhost:5173/__/auth/handler&scope=openid+…/userinfo.email" }

Two controls make that meaningful — a disabled provider fails, so the success is not just an
endpoint that returns 200 for anything:

    providerId=phone   (not configured) → HTTP 400  OPERATION_NOT_ALLOWED: identity provider
                                                     configuration is not found
    providerId=bogus   (invalid id)     → HTTP 400  same

So the provider is on, the OAuth client exists, and `localhost` is an authorised redirect
target.

### A wrong method, recorded so it is not repeated

The first attempt concluded the provider was **disabled**, from this response:

    GET identitytoolkit/v3/relyingparty/getProjectConfig?key=…
    HTTP 200
    { "projectId": "68849034474",
      "authorizedDomains": ["localhost","nexworkgpt.firebaseapp.com",
                            "nexworkgpt.web.app","127.0.0.1"] }

No `signInMethods`, no `oauthIdpConfigs`, no `idpConfigs` — which reads exactly like a
project with nothing enabled. It is not. **That endpoint does not return provider lists to a
web API key**, so its silence carries no information at all. Absence of a field here is not
evidence of absence of a provider, and a screenshot of the console was right all along.

The lesson worth keeping: before concluding "X is disabled" from a response, find a request
whose *outcome* differs when X is enabled, and run a control you know is off. Comparing
against nothing proves nothing.

### What actually remains

Everything on this side of the handshake is verified working, observed live in a browser:

- the Firebase auth iframe loads (`frame-src` permits the auth domain)
- the popup opens in-app (`setWindowOpenHandler` permits it)
- no console errors, and `getProjectConfig` returns 200

The flow then reaches `accounts.google.com/v3/signin/identifier` — Google's "enter your
email" page — because an automated browser has no Google session. That is a limit of the
testing environment, not a fault in the app.

**To finish it:** sign in by hand.

1. `npm run desktop:dev`
2. Click **Continue with Google**, sign in with a real account.
3. Confirm you land back in the app signed in.

Then confirm the packaged path, which uses a different origin (`127.0.0.1:3199` rather than
`localhost:5173` — both are already authorised):

4. `npm run dist`, install, and repeat.

**Done when:** a signed-in session shows your account and the app is usable.
**If it fails**, the app surfaces the specific code rather than failing silently —
`auth/operation-not-allowed` (provider off), `auth/popup-blocked`, or
`auth/redirect-domain-not-authorized` (a domain missing from the console).

## 2. The two project tabs render

**Status: automated.**
Check: `npm run test:render` — mounts `ProjectBlockersTab` and `ProjectTimelineTab`
with real records in the real store and asserts the rendered HTML.

It covers mounting, the `:project` route param, store selection, per-project scoping, urgency
ordering, the empty state, and an absent `:project`. It deliberately does **not** claim to
cover the auth gate, Firestore, or the Electron shell.

**Worth a human eye anyway**, because a server render cannot tell you a control feels right.
Run `npm run desktop:dev`, sign in, open a project, and click **Blockers** and **Timeline**.
Raise a blocker, resolve it, then show resolved. Filter the timeline.

---

## 3. Firestore sync, end to end

**Status: needs a human.** Needs two machines or two browsers.

The rules are checked against the code by `npm run test:rules-vs-code`, and the sync policy
has its own suite. Neither proves that a record written on one machine appears on another.

**Do this:**

1. Sign in on browser A. Create a project, add a task, add a blocker.
2. Sign in on the **same account** in browser B (use a private window so it is a genuinely
   separate session).
3. Confirm the project, task and blocker appear without a manual refresh.
4. Edit the task on B; confirm it updates on A.
5. Confirm a record deleted on B stays deleted on A rather than reappearing from cache.

**Then confirm the isolation**, which is the part that actually matters for a per-account app:

6. Sign in on browser C with a **different** Google account.
7. Confirm browser C sees **none** of browser A's data.

Step 7 is the one that must pass. If any record leaks across accounts, that is a
`firestore.rules` defect, not a sync bug.

---

## 4. WhatsApp message delivery

**Status: needs a human.** Needs a real WhatsApp account and a real recipient number.

`sidecar/testSidecar.mjs` covers the rule engine, the cooldown, media opt-in and first-match
wins — the logic. None of that proves a message reaches a phone.

**Do this:**

1. Link the WhatsApp account in **Settings**.
2. Send an inbound WhatsApp message from a real phone to the linked number.
3. Confirm it appears in the app, attributed to the right contact.
4. Confirm the auto-reply rule fires — and that a **second** matching message inside the
   cooldown does **not** produce a second reply. Double-send was a real bug here.
5. Send a message the rules should *not* answer. It should stay silent.

The cooldown is the part most likely to regress silently, because it is a Map in memory that
is pruned: restarting the sidecar clears it.

---

## 5. The Windows installer is blocked by Application Control

**Status: environment.** Blocked by machine policy, not by code.

The `.exe` is rejected by an Application Control / WDAC policy on this machine. Signing may
or may not help: if the policy is publisher-allow-listed, it checks the **certificate
subject**, and a new certificate from a different CA will still be rejected. If it is
hash/path-based, no amount of signing will help.

**Find out which, before buying anything:**

1. Open **Event Viewer** → **Applications and Logs** → **Microsoft** → **Windows** →
   **CodeIntegrity** → **Operational**.
2. Find the most recent NexGPT block. The message names the policy and the reason.
3. **Publisher rule** → a certificate from a recognised CA may pass; read the policy's allowed
   publishers.
4. **Hash rule** → signing is pointless here; the policy pins the file hash.

**To check your own policy**, run in an elevated PowerShell:

    Get-CimInstance -ClassName Win32_DeviceGuard -Namespace root\Microsoft\Windows\DeviceGuard |
      Select-Object CodeIntegrityPolicyEnforcementStatus, CodeIntegrityPolicyFileHashes, CodeIntegrityPolicyVerifiedAndReputablePolicyNames

**If signing does turn out to help**, the cheapest route by far is free:

- **SignPath Community** — free code signing for open source.
- **Azure Artifact Signing** — was evaluated and is *not* available here: it is blocked on
  sponsored subscriptions.
- A standard OV/EV certificate from DigiCert, Sectigo or GlobalSign — roughly $70–$400/year.
  EV is not required for reputation here.

The app already sets everything else up: `com.nexgpt.desktop`, ProductName, CompanyName and
LegalCopyright are all correct, and no `WORKOS` string survives in the shipped executable.

**Built and unblocked locally?** Unpackaged builds (`npm run desktop:dev`) are not subject
to the same check and do run.