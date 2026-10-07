/**
 * WORKOS desktop — Electron main process.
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

const { app, BrowserWindow, shell, dialog, ipcMain } = require('electron');
const { spawn } = require('child_process');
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
          'WORKOS backend stopped',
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

async function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 940,
    minWidth: 900,
    minHeight: 620,
    show: false,
    backgroundColor: '#08090b', // matches the app's base colour, so there is no white flash
    title: 'NexGPT',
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
   */
  const AUTH_ORIGINS = new Set([
    'https://accounts.google.com',
    'https://nexworkgpt.firebaseapp.com',
    'https://projectId.firebaseapp.com',
  ]);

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
    const allowed =
      [BACKEND_URL, DEV_SERVER_URL].some((u) => url.startsWith(u)) || isAuthOrigin(url);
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
    session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
      if (!details.url.startsWith(BACKEND_URL)) {
        callback({});
        return;
      }
      callback({
        responseHeaders: {
          ...details.responseHeaders,
          'Content-Security-Policy': ["script-src 'self' https://apis.google.com https://www.gstatic.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com data:; img-src 'self' data: blob:; media-src 'self' blob:; frame-src 'self' https://nexworkgpt.firebaseapp.com https://accounts.google.com; connect-src 'self' http://127.0.0.1:3199 https://generativelanguage.googleapis.com https://api.openai.com https://api.anthropic.com https://openrouter.ai https://api.spacebunny.ai https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://oauth2.googleapis.com https://www.googleapis.com https://firebaseinstallations.googleapis.com https://firestore.googleapis.com https://*.firebaseio.com wss://*.firebaseio.com https://nexworkgpt-default-rtdb.asia-southeast1.firebasedatabase.app; object-src 'none'; base-uri 'none'; form-action 'self' https://accounts.google.com https://nexworkgpt.firebaseapp.com; frame-ancestors 'none'"],
        },
      });
    });
  }

  const target = isDev ? DEV_SERVER_URL : BACKEND_URL;
  await mainWindow.loadURL(target);

  if (isDev) mainWindow.webContents.openDevTools({ mode: 'detach' });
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

/** Reports whether the backend came up, so the UI can explain itself. */
ipcMain.handle('desktop:backend-status', () => ({
  backendUrl: BACKEND_URL,
  dev: isDev,
  platform: process.platform,
  versions: {
    app: app.getVersion(),
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    node: process.versions.node,
  },
}));
