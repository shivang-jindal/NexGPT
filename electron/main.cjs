/**
 * NexGPT desktop — Electron main process.
 *
 * ## Shape of the app
 *
 * The Node backend in `sidecar/` is the app. It already owns durable storage,
 * the consent-gated terminal, the Supabase wiring and the WhatsApp bridge.
 * Rather than reimplement any of that in Electron, this process does exactly
 * three things:
 *
 *   1. Spawns the backend as a child process.
 *   2. Waits until the backend reports healthy.
 *   3. Opens a window pointed at the backend.
 *
 * Pointing the window at the backend (rather than loading `dist/index.html`
 * from `file://`) is deliberate: the frontend and the API then share the
 * origin `http://127.0.0.1:3199`, so there is no CORS negotiation at all, and
 * `file://` quirks (opaque origin, blocked fetch) never come up. The backend
 * serves the built frontend itself.
 *
 * ## Why the child process and not in-process
 *
 * `whatsapp-web.js` drives a Chromium instance and the sidecar can be killed
 * and restarted independently. Isolating it means a crash in the WhatsApp
 * client cannot take the window down with it, and it keeps the door open for a
 * future "restart backend" action.
 *
 * Dev mode loads the Vite dev server so hot reload still works; production
 * loads the backend's static route.
 */

'use strict';

const { app, BrowserWindow, shell, dialog, ipcMain,
  safeStorage,
} = require('electron');
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const http = require('http');

const ROOT = path.join(__dirname, '..');
const BACKEND_PORT = Number(process.env.WORKOS_SIDECAR_PORT || 3199);
const BACKEND_HOST = '127.0.0.1';
const BACKEND_URL = `http://${BACKEND_HOST}:${BACKEND_PORT}`;

const DEV_SERVER_URL = process.env.WORKOS_DEV_SERVER || 'http://localhost:5173';
const isDev = !app.isPackaged;

/** How long to wait for the backend before giving up and telling the user. */
const BOOT_TIMEOUT_MS = 30_000;

let backend = null;
let mainWindow = null;

/* ------------------------------------------------------------------ */
/* Backend lifecycle                                                   */
/* ------------------------------------------------------------------ */

/**
 * Spawns `sidecar/server.cjs` using Electron's own bundled Node, so a user
 * needs nothing installed.
 */
function startBackend() {
  const out = (tag) => (chunk) => {
    for (const line of chunk.toString().split('\n')) {
      if (line.trim()) console.log(`[backend:${tag}] ${line}`);
    }
  };

  // The script path points inside `app.asar`, which Electron's fs layer can
  // read. The working directory must be a REAL directory, though: in a
  // packaged app `__dirname` resolves to `.../resources/app.asar`, which is a
  // file, and spawning with that as cwd fails with ENOENT. `userData` is a
  // genuine, writable, per-user directory, so it is the right place to run
  // from. The backend derives all of its own paths from `__dirname` and
  // `WORKOS_PACKAGED`, so it does not depend on cwd.
  const cwd = app.getPath('userData');

  backend = spawn(process.execPath, [path.join(ROOT, 'sidecar', 'server.cjs')], {
    cwd,
    env: {
      ...process.env,
      // ELECTRON_RUN_AS_NODE makes the Electron binary behave as plain Node, so
      // the same executable that hosts the window also runs the server.
      ELECTRON_RUN_AS_NODE: '1',
      // Tells the backend it is packaged, which moves every writable path out
      // of the read-only app.asar and into the user's profile directory.
      WORKOS_PACKAGED: app.isPackaged ? '1' : '0',
      // The authoritative writable root. Electron already resolved it, so the
      // backend uses this rather than guessing a folder name of its own.
      WORKOS_USER_DATA: app.getPath('userData'),
    },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });

  backend.stdout?.on('data', out('out'));
  backend.stderr?.on('data', out('err'));

  backend.on('exit', (code, signal) => {
    backend = null;
    // A clean shutdown is our own doing; anything else is worth surfacing.
    if (!isShuttingDown && code !== 0) {
      console.error(`[desktop] backend exited unexpectedly (code ${code}, signal ${signal})`);
      if (mainWindow && !mainWindow.isDestroyed()) {
        dialog.showErrorBox(
          'NexGPT backend stopped',
          `The local backend exited unexpectedly (code ${code}).\n\n` +
            'The app will try to keep running, but features that need the backend ' +
            '(storage, WhatsApp, terminal) will be unavailable until it restarts.',
        );
      }
    }
  });

  backend.on('error', (err) => {
    console.error('[desktop] failed to spawn backend:', err.message);
  });

  return backend;
}

let isShuttingDown = false;

function stopBackend() {
  isShuttingDown = true;
  if (!backend) return;
  try {
    backend.kill();
  } catch {
    /* already gone */
  }
  backend = null;
}

/** Resolves true once `/health` answers, false on timeout. */
function waitForBackend(timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  return new Promise((resolve) => {
    const attempt = () => {
      const req = http.get(`${BACKEND_URL}/health`, { timeout: 1500 }, (res) => {
        res.resume();
        if (res.statusCode === 200) return resolve(true);
        retry();
      });
      req.on('error', retry);
      req.on('timeout', () => {
        req.destroy();
        retry();
      });
    };
    const retry = () => {
      if (Date.now() > deadline) return resolve(false);
      setTimeout(attempt, 250);
    };
    attempt();
  });
}

/* ------------------------------------------------------------------ */
/* Window                                                              */
/* ------------------------------------------------------------------ */

/**
 * Finds the application icon for the window and taskbar.
 *
 * Two layouts have to be handled. Unpacked, `build/icon.png` sits beside the sources.
 * Packaged, the sources are inside app.asar and only the unpacked resources directory
 * exists on disk, so the PNG has to sit there too - which is what `extraResources`
 * in package.json is for.
 *
 * Returns undefined rather than throwing if it cannot find one: a missing icon is a
 * cosmetic defect, and refusing to open the window over it would be far worse.
 */
function resolveAppIcon() {
  const candidates = app.isPackaged
    ? [
        // electron-builder unpacks extraResources next to app.asar.
        path.join(process.resourcesPath, 'icon.png'),
        path.join(__dirname, '..', 'build', 'icon.png'),
      ]
    : [
        path.join(ROOT, 'build', 'icon.png'),
        path.join(__dirname, '..', 'build', 'icon.png'),
      ];

  for (const c of candidates) {
    try {
      if (fs.existsSync(c)) return c;
    } catch {
      /* try the next candidate */
    }
  }
  return undefined;
}

async function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 940,
    minWidth: 900,
    minHeight: 620,
    show: false,
    backgroundColor: '#08090b', // matches the app's base colour, so there is no white flash
    title: 'NexGPT',
    // Without this, Windows shows Electron's default gear in the title bar and the
    // taskbar. The icon is resolved rather than hard-coded to build/icon.png because
    // that path does not exist inside app.asar in a packaged build - the packaged app
    // has to read it from the unpacked resources directory instead.
    icon: resolveAppIcon(),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      // No debugger in a shipped build.
      devTools: !app.isPackaged,
    },
  });

  // Show only once there is something to look at. Painting an empty window
  // first reads as "broken" on a slow boot.
  mainWindow.once('ready-to-show', () => mainWindow?.show());

  /**
   * Origins permitted to open as an in-app child window.
   *
   * Google Sign-In opens a popup. Denying it (the previous behaviour) sent
   * the flow to the system browser, where the result can never return to the
   * app, so authentication silently failed. Matching on the parsed origin
   * rather than a substring means a lookalike URL cannot be used to smuggle
   * an arbitrary site into an in-app window.
   *
   * The Firebase auth domain is read from the environment rather than pasted in.
   * It used to be hardcoded here *and* again in the CSP below, which is two places to
   * update when the Firebase project changes — and when only one was updated the app
   * failed sign-in with no error anyone could act on. The list also contained a literal
   * `https://projectId.firebaseapp.com` placeholder left from a template, which never
   * matched anything and read as though the domain were configurable.
   *
   * `.env.local` is loaded here if present. Nothing secret is read: this is the public
   * web config, and `VITE_` values are compiled into the browser bundle regardless.
   */
  try {
    if (typeof process.loadEnvFile === 'function' && fs.existsSync(path.join(__dirname, '..', '.env.local'))) {
      process.loadEnvFile(path.join(__dirname, '..', '.env.local'));
    }
  } catch {
    // A missing or unreadable env file leaves the defaults below in place.
  }

  const authDomain = process.env.VITE_FIREBASE_AUTH_DOMAIN;
  const AUTH_ORIGINS = new Set(
    [
      'https://accounts.google.com',
      // Only ever an https origin — an authDomain that is already a URL, or is empty,
      // must not widen this into something attacker-supplied.
      authDomain && /^[\w.-]+\.[a-z]{2,}$/i.test(authDomain) ? `https://${authDomain}` : null,
      // Fallback for a packaged build with no env file beside it.
      'https://nexworkgpt.firebaseapp.com',
    ].filter(Boolean),
  );

  function isAuthOrigin(url) {
    try {
      return AUTH_ORIGINS.has(new URL(url).origin);
    } catch {
      return false;
    }
  }

  // External links open in the real browser, never inside the app shell.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    // The auth popup must stay in-app so it can post its result back.
    if (isAuthOrigin(url)) return { action: 'allow' };
    if (/^https?:\/\//.test(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  mainWindow.webContents.on('will-navigate', (event, url) => {
    // The redirect leg of signInWithRedirect navigates the main frame to
    // Google and back, so those origins must be navigable too.
    //
    // This compares ORIGINS. It used to use `url.startsWith(BACKEND_URL)`, which is
    // bypassable: `new URL('http://127.0.0.1:3199@evil.example/steal')` has the
    // literal prefix `http://127.0.0.1:3199` but its real origin is
    // `http://evil.example`. The window would navigate there, the preload would
    // re-run for the new document, and the attacker's page would be handed
    // `window.workosDesktop` — the bridge to the OS keychain holding the AI keys.
    //
    // Any string containing userinfo (`user:pass@host`) is refused outright, which
    // also covers the same trick against the other allowed URLs.
    let parsed = null;
    try {
      parsed = new URL(url);
    } catch {
      parsed = null;
    }

    const hasUserinfo = Boolean(parsed && parsed.username) || Boolean(parsed && parsed.password);
    const allowed =
      !hasUserinfo &&
      parsed !== null &&
      (parsed.origin === BACKEND_URL ||
        parsed.origin === new URL(DEV_SERVER_URL).origin ||
        isAuthOrigin(url));

    if (!allowed) {
      event.preventDefault();
      if (/^https?:\/\//.test(url)) void shell.openExternal(url);
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  const healthy = await waitForBackend(BOOT_TIMEOUT_MS);
  if (!healthy) {
    // Still open the window: the UI is built to degrade without the backend
    // and can show the operator exactly what is missing.
    dialog.showErrorBox(
      'Backend did not start',
      `NexGPT could not reach its local backend at ${BACKEND_URL} within ` +
        `${BOOT_TIMEOUT_MS / 1000} seconds.\n\n` +
        'The window will still open, but storage, WhatsApp and the terminal ' +
        'need that service. Check the terminal output for the reason.',
    );
  }

  /* ---------------------------------------------------------------- */
  /* Hardening: keep the shipped window non-inspectable                */
  /* ---------------------------------------------------------------- */

  if (app.isPackaged) {
    const { session } = require('electron');

    // A <webview> would host a page in a weaker context than this shell.
    mainWindow.webContents.on('will-attach-webview', (e) => e.preventDefault());

    // Where "Inspect element" lives.
    mainWindow.webContents.on('context-menu', (e) => e.preventDefault());

    // Belt and braces: even if devTools were re-enabled, the shortcuts that
    // open it are swallowed, as is view-source.
    mainWindow.webContents.on('before-input-event', (event, input) => {
      const k = String(input.key || '').toLowerCase();
      const blocked =
        input.key === 'F12' ||
        (input.control && input.shift && (k === 'i' || k === 'j' || k === 'c')) ||
        (input.control && k === 'u');
      if (blocked) event.preventDefault();
    });

    // CSP as a response header: constrains the packaged window only, leaving
    // `npm run dev` completely unaffected.
    //
    // The Firebase auth origin comes from AUTH_ORIGINS, so the CSP and the popup
    // allowlist cannot drift apart. They were the same literal pasted into both, which is
    // how a project change could break sign-in with nothing pointing at the cause.
    const cspAuth = [...AUTH_ORIGINS].join(' ');
    session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
      if (!details.url.startsWith(BACKEND_URL)) {
        callback({});
        return;
      }
      callback({
        responseHeaders: {
          ...details.responseHeaders,
          'Content-Security-Policy': [
            "script-src 'self' https://apis.google.com https://www.gstatic.com; " +
            "style-src 'self' 'unsafe-inline'; " +
            "font-src 'self' data:; " +
            "img-src 'self' data: blob:; " +
            "media-src 'self' blob:; " +
            // The auth iframe is what signInWithPopup loads first; without it here the
            // popup never appears and sign-in fails with no console error.
            `frame-src 'self' ${cspAuth}; ` +
            "connect-src 'self' http://127.0.0.1:3199 https://generativelanguage.googleapis.com https://api.openai.com https://api.anthropic.com https://openrouter.ai https://api.spacebunny.ai https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://oauth2.googleapis.com https://www.googleapis.com https://firebaseinstallations.googleapis.com https://firestore.googleapis.com https://*.firebaseio.com wss://*.firebaseio.com https://nexworkgpt-default-rtdb.asia-southeast1.firebasedatabase.app; " +
            "object-src 'none'; " +
            "base-uri 'none'; " +
            // form-action governs the redirect fallback's POST back to the auth domain.
            `form-action 'self' ${cspAuth}; ` +
            "frame-ancestors 'none'",
          ],
        },
      });
    });
  }

  const target = isDev ? DEV_SERVER_URL : BACKEND_URL;
  await mainWindow.loadURL(target);

  // DevTools used to open automatically on every development launch. It made the app
  // look like a debug build and left a second window behind that the user then had to
  // close, which is a poor first impression of a desktop application.
  //
  // Now opt-in: set NEXGPT_DEVTOOLS=1, or press F12 / Ctrl+Shift+I, which still work
  // because devTools stays enabled for unpackaged runs.
  if (isDev && process.env.NEXGPT_DEVTOOLS === '1') {
    mainWindow.webContents.openDevTools({ mode: 'detach' });
  }
}

/* ------------------------------------------------------------------ */
/* Single instance                                                     */
/* ------------------------------------------------------------------ */

// Two copies would fight over port 3199 and the same on-disk data files.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(async () => {
    startBackend();
    await createWindow();

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) void createWindow();
    });
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });

  app.on('before-quit', stopBackend);
  process.on('exit', stopBackend);
}

/* ------------------------------------------------------------------ */
/* Minimal IPC for the preload bridge                                  */
/* ------------------------------------------------------------------ */

/* ------------------------------------------------------------------ */
/* OS-keychain secret store                                             */
/*                                                                         */
/* Only secret material lives here. Labels and metadata stay in the       */
/* renderer's localStorage so the key list renders without unlocking       */
/* anything.                                                               */
/* ------------------------------------------------------------------ */

/**
 * Slot names the renderer may use.
 *
 * A fixed allowlist rather than a prefix, because a prefix would let a
 * compromised renderer read any file in the profile by choosing a name. This
 * way the reachable set is exactly what is written here.
const SECRET_SLOTS = new Set(['ai-provider-key']);

/** Where the encrypted blobs live. Inside userData, never in the bundle. */
const secretFile = (slot) => path.join(app.getPath('userData'), 'secrets', `${slot}.bin`);

/**
 * Rejects anything that is not an allowlisted slot.
 *
 * Checked even though the renderer already restricts itself, because this is the
 * process that would actually write to disk.
 */
function assertSlot(slot) {
  if (typeof slot !== 'string' || !SECRET_SLOTS.has(slot)) {
    throw new Error('Unknown secret slot');
  }
}

/**
 * Refuses an IPC call that did not come from the app's own top-level frame.
 *
 * The slot allowlist decides WHICH secret can be touched. This decides WHO is asking,
 * and it was missing entirely - every handler took `_event` and discarded it, so an
 * iframe, the Google sign-in popup, or any page reached by the navigation bypass above
 * could call `secrets:get` and receive the plaintext AI provider key.
 *
 * The check is deliberately strict: the sender must be the main window AND its frame
 * must be the top-level one. A sub-frame - however same-origin - is refused.
 */
function assertTrustedSender(event) {
  const wc = mainWindow && mainWindow.webContents;
  if (!wc || event.sender !== wc) {
    throw new Error('Untrusted IPC sender');
  }
  if (event.senderFrame && event.senderFrame !== wc.mainFrame) {
    throw new Error('Untrusted IPC frame');
  }
}

/**
 * Whether the OS will actually protect what we hand it.
 *
 * Reported honestly rather than assumed: on Linux this is false without a
 * keyring daemon, and the renderer needs to know so it can tell the operator.
 */
ipcMain.handle('secrets:available', (event) => {
  assertTrustedSender(event);
  return safeStorage.isEncryptionAvailable();
});

/**
 * Encrypts a secret and writes it.
 *
 * Written with mode 0600 where the platform honours it. The directory is created
 * here rather than assumed, because on a fresh profile it does not exist and a
 * bare writeFile would fail.
 */
ipcMain.handle('secrets:set', (event, slot, value) => {
  assertTrustedSender(event);
  assertSlot(slot);
  if (typeof value !== 'string' || value.length === 0) {
    throw new Error('A non-empty string is required');
  }
  if (!safeStorage.isEncryptionAvailable()) {
    throw new Error('OS encryption is unavailable on this machine');
  }
  const file = secretFile(slot);
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const blob = safeStorage.encryptString(value);
  fs.writeFileSync(file, blob, { mode: 0o600 });
  return true;
});

/**
 * Reads and decrypts a secret.
 *
 * Returns null rather than throwing when the file is absent or undecryptable:
 * "nothing stored" is a normal state the UI must handle, not an error. The
 * renderer then falls back rather than being handed an error it cannot act on.
 */
ipcMain.handle('secrets:get', (event, slot) => {
  assertTrustedSender(event);
  assertSlot(slot);
  if (!safeStorage.isEncryptionAvailable()) return null;
  const file = secretFile(slot);
  if (!fs.existsSync(file)) return null;
  try {
    return safeStorage.decryptString(fs.readFileSync(file));
  } catch {
    // A different machine, a different Windows user, or a corrupted blob. The
    // caller falls back; it must not be handed garbage.
    return null;
  }
});

/** Removes a stored secret. Safe to call when nothing is stored. */
ipcMain.handle('secrets:delete', (event, slot) => {
  assertTrustedSender(event);
  assertSlot(slot);
  const file = secretFile(slot);
  if (fs.existsSync(file)) fs.rmSync(file, { force: true });
  return true;
});

/** Reports whether a slot holds something. Never the value. */
ipcMain.handle('secrets:has', (event, slot) => {
  assertTrustedSender(event);
  assertSlot(slot);
  return fs.existsSync(secretFile(slot));
});

/** Reports whether the backend came up, so the UI can explain itself. */
ipcMain.handle('desktop:backend-status', (event) => {
  assertTrustedSender(event);
  return {
    backendUrl: BACKEND_URL,
    dev: isDev,
    platform: process.platform,
    versions: {
      app: app.getVersion(),
      electron: process.versions.electron,
      chrome: process.versions.chrome,
      node: process.versions.node,
    },
  };
});
