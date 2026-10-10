# NexGPT is a desktop application

It is a packaged Electron program for Windows. The deliverable is an executable:

    release\NexGPT-0.1.0-x64.exe          installer
    release\NexGPT-0.1.0-portable.exe     run-from-anywhere build
    release\win-unpacked\NexGPT.exe      the unpacked application

## Why there is a browser engine in here

Electron applications render HTML, so the UI is built with React and Vite and the
renderer runs on Chromium. That is an implementation detail, not the shape of the
product: there is no URL to visit, nothing is hosted, and nothing leaves the machine
except the AI calls you make and whatever you choose to sync.

The renderer is served from a loopback backend **inside the app**:

    http://127.0.0.1:3199

The app starts that backend itself and shuts it down on exit. You never run it by
hand unless you are working on the code.

## Running it

Packaged, the normal way:

    npm run dist          # build, package, and verify
    release\NexGPT-0.1.0-x64.exe

During development:

    npm run desktop:dev    # Electron against the current build
    npm run sidecar        # just the backend, on 127.0.0.1:3199

`npm run dist` produces three things worth knowing about:

- the installer and the portable build
- `release/win-unpacked/`, which is the application itself
- a package verification step that **fails the build** if an env file, a session or
  key material ended up inside the package

## Where your data lives

Inside your Windows profile, not in the repository:

    %APPDATA%\NexGPT\data        stock, contacts, campaigns, screenshots
    %APPDATA%\NexGPT\auth        WhatsApp paired-device session
    %APPDATA%\NexGPT\secrets     AI provider keys, encrypted by the OS

The repo's `data/` folder is only used when running the backend directly from source.
A packaged app never writes there, which is why it is git-ignored.

Local storage is namespaced per account (`workos::v1:u_<uid>`) so a second operator
signing in on the same machine does not inherit the first one's records.

## AI keys

The AI provider keys are the one thing deliberately kept out of the cloud. They are
stored through the operating system credential store - DPAPI on Windows - rather than
in plain text. Only the key material is encrypted there; labels and metadata stay in
local storage so the key list renders without unlocking anything.

This is enforced by `partition()` in the sync layer and tested by
`npm run test:secrets`. The test would fail if a secret ever appeared in the
local-storage half.

## Firebase, and what is *not* deployed

Firebase is used for three things: sign-in, the security rules for stored records,
and syncing them per account.

It is **not** used for hosting. `firebase.json` has no `hosting` section, and there
should not be one. Publishing `dist/` to Firebase Hosting would produce something that
looks like the product and cannot do any of it: no backend, no sign-in enforcement, no
local disk.

What you deploy is the rules:

    npx firebase-tools login
    npx firebase-tools deploy --only firestore:rules,database

## Known packaging limitations

- **The installer is unsigned.** Windows SmartScreen warns on first run, and some
  managed machines block the unpacked build outright via Application Control. Signing
  with a code-signing certificate is the fix, and it needs a certificate you own.
