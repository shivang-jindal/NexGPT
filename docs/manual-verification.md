# Manual verification checklist

Everything here needs a real Google account, a real phone, or a real machine policy. None of
it can be automated, and none of it should be claimed as verified until a person has done
it. This file exists so the gaps are written down rather than remembered.

Each item states the exact observation that decides it — not "check that it works".

---

## 1. Enable the Google sign-in provider

**Status: not done. The app cannot sign in until this is.**

This was found by running the app, not by reading it. Clicking "Continue with Google" opens
the Firebase auth popup and reaches Google's sign-in page correctly — the iframe loads, the
window opens, the CSP and the Electron allowlist both permit it. Google then shows a blank
identifier page because the automated browser has no Google session, which is expected.

The finding is in what Firebase reports about the project:

    GET https://www.googleapis.com/identitytoolkit/v3/relyingparty/getProjectConfig
    -> 200

    {
      "projectId": "68849034474",
      "authorizedDomains": [
        "localhost",
        "nexworkgpt.firebaseapp.com",
        "nexworkgpt.web.app",
        "127.0.0.1"
      ]
    }

That is the **whole** response. `signInMethods`, `idpConfigs` and `oauthIdpConfigs` are all
absent, which is what a project with **no sign-in provider enabled at all** returns. With a
provider enabled, `oauthIdpConfigs` contains entries such as `["google.com"]`.

The authorised domains are already correct — `localhost` and `127.0.0.1` are both there, so
nothing else needs adding for local use.

**Do this:**

1. Open the Firebase console → **Authentication** → **Sign-in method**.
2. Click **Google**.
3. Choose a **support email address** — this is the one required field and the most common
   reason the enable button stays disabled.
4. Toggle **Enable**, then **Save**.

**Done when:** the `getProjectConfig` response above includes `"oauthIdpConfigs": ["google.com"]`,
and signing in returns to the app without an error.

**If sign-in fails afterwards**, the error is surfaced rather than silent — the app maps
`auth/popup-blocked`, `auth/popup-closed-by-user` and `auth/operation-not-allowed` to specific
messages. `operation-not-allowed` means the provider is still not enabled; it is not a code
problem.

---

## 2. The two project tabs render

**Status: automated.** `npm run test:render` mounts `ProjectBlockersTab` and
`ProjectTimelineTab` with real records in the real store and asserts the rendered HTML.

It covers mounting, the `:project` route param, store selection, per-project scoping, urgency
ordering, the empty state, and an absent `:project`. It deliberately does **not** claim to
cover the auth gate, Firestore, or the Electron shell.

**Worth a human eye anyway**, because a server render cannot tell you a control feels right.
Run `npm run desktop:dev`, sign in, open a project, and click **Blockers** and **Timeline**.
Raise a blocker, resolve it, then show resolved. Filter the timeline.

---

## 3. Firestore sync, end to end

**Status: not verified. Needs two machines or two browsers.**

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

**Status: not verified. Needs a real WhatsApp account and a real recipient number.**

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

**Status: environment, not code.**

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