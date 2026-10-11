/**
 * Filesystem layout for the backend.
 *
 * ## The problem this solves
 *
 * In development the backend keeps its state beside the source: `data/`,
 * `sidecar/.auth/`, `sidecar/config.json`. That is convenient and git-ignored.
 *
 * In the packaged desktop app it is impossible. The code lives inside
 * `app.asar`, which is a read-only archive inside `Program Files`. Writing there
 * either fails outright or, worse, appears to succeed and vanishes on update.
 * It also would be wrong to ship one operator's `sidecar/.auth/` — that is a
 * paired-device credential for a WhatsApp account.
 *
 * So: when packaged, every writable path moves to a per-user directory outside
 * the installation. When running from source, nothing changes.
 *
 * ## Where secrets come from
 *
 * No environment file is ever shipped. A packaged install reads, in order:
 *
 *   1. Real OS environment variables.
 *   2. `<userData>/.env`, if the operator created one.
 *
 * That file lives in the user's own profile directory, outside the application,
 * which is the correct home for a service-role key. It is never packaged, never
 * committed, and never reachable by the renderer.
 */

'use strict';

const os = require('os');
const path = require('path');
const fs = require('fs');

/** True when running from inside a packaged Electron application. */
function isPackaged() {
  if (process.env.WORKOS_PACKAGED === '1') return true;
  // Packaged code is served from inside `app.asar`; a source checkout is not.
  return /[\\/]app\.asar([\\/]|$)/.test(__dirname);
}

/**
 * Per-user, writable directory for this app's state.
 *
 *   Windows  %APPDATA%\NexGPT
 *   macOS    ~/Library/Application Support/NexGPT
 *   Linux    $XDG_CONFIG_HOME/workos  (or ~/.config/workos)
 */
function userDataDir() {
  // Authoritative when the Electron shell started us: it owns the folder and
  // already resolved it, so there is nothing to recompute or disagree about.
  const fromShell = (process.env.WORKOS_USER_DATA || '').trim();
  if (fromShell) return path.join(fromShell);

  // Standalone sidecar (tests, or `npm run sidecar` with no shell).
  if (process.platform === 'win32') {
    const base = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
    return path.join(base, 'NexGPT');
  }
  if (process.platform === 'darwin') {
    // Keeps the old brand name on purpose, like the localStorage keys. Renaming the
    // directory would point every existing macOS install at an empty folder and look
    // exactly like data loss. Windows is the only shipped target today, so this is
    // belt-and-braces - but it is not a rename to make later on a whim either.
    return path.join(os.homedir(), 'Library', 'Application Support', 'WORKOS');
  }
  const base = process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config');
  return path.join(base, 'workos');
}

/** Creates the directory if needed and returns it. */
function ensure(dir) {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  return dir;
}

/**
 * Resolves every path the backend uses.
 *
 * Packaged builds put every writable path in the user's profile directory,
 * because `app.asar` is read-only. Source runs keep the exact locations this
 * project has always used, so an existing WhatsApp pairing, the terminal
 * consent file and the local data store all survive this change rather than
 * being silently orphaned.
 */
function resolvePaths() {
  const projectRoot = path.join(__dirname, '..');
  const packaged = isPackaged();
  const sidecarDir = path.join(projectRoot, 'sidecar');

  // Resolved once so every data location below derives from the same value.
  // Previously this was an inline ternary on `dataDir`, which meant the new
  // screenshot paths could not be expressed without duplicating it.
  const dataDir = packaged
    ? path.join(ensure(userDataDir()), 'data')
    : path.join(projectRoot, 'data');

  const paths = {
    packaged,
    projectRoot,

    /** Read-only: the built frontend. Present only in a packaged build. */
    distDir: path.join(projectRoot, 'dist'),

    // --- writable state -------------------------------------------------
    dataDir,

    // The WhatsApp session is a paired-device credential. It stays exactly
    // where it was in development, and moves outside the install when packaged.
    authDir: packaged
      ? path.join(ensure(userDataDir()), 'auth')
      : path.join(sidecarDir, '.auth'),

    configFile: packaged
      ? path.join(ensure(userDataDir()), 'config.json')
      : path.join(sidecarDir, 'config.json'),

    inboundLog: packaged
      ? path.join(ensure(userDataDir()), 'inbound.jsonl')
      : path.join(sidecarDir, 'inbound.jsonl'),

    /**
     * Screenshot bytes. Kept out of the data store so a sync or an export
     * never sweeps multi-megabyte images along with the documents.
     */
    uploadsDir: path.join(dataDir, 'uploads'),

    /**
     * Per-operator upload sequence counters. Separate from uploadsDir so
     * counting them as screenshots is impossible.
     */
    countersDir: path.join(dataDir, 'counters'),

    /** Optional operator-supplied env file. Outside the installation. */
    userEnvFile: path.join(packaged ? ensure(userDataDir()) : projectRoot, '.env'),
  };

  ensure(paths.dataDir);
  ensure(paths.authDir);

  // Reported in the boot banner so the operator can find their data.
  paths.stateBase = packaged ? userDataDir() : sidecarDir;
  return paths;
}

module.exports = { isPackaged, userDataDir, ensure, resolvePaths };
