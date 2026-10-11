/**
 * NexGPT desktop — preload bridge.
 *
 * Deliberately tiny. The renderer is an ordinary web app and must stay
 * ordinary: `contextIsolation` is on, `nodeIntegration` is off, and the
 * renderer is sandboxed. Nothing here exposes the filesystem, child processes,
 * or the terminal bridge.
 *
 * If a future feature needs one of those, it should go through the backend's
 * own consent-gated API — not through a widening preload surface.
 */

'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('workosDesktop', {
  /** True when running inside the desktop shell rather than a plain browser. */
  isDesktop: true,

  /**
   * Backend metadata. Resolves to null if the main process is not ready, which
   * should not happen but is cheaper to handle than to crash on.
   */
  backendStatus: () => ipcRenderer.invoke('desktop:backend-status').catch(() => null),

  /**
   * OS-keychain storage for secret material.
   *
   * Named slots from a fixed allowlist, never a path and never a generic
   * key/value store. A compromised renderer cannot use this to read a file from
   * the profile: the reachable set is decided in the main process and re-checked
   * there, so a name it invents is rejected rather than sanitised.
   *
   * Every call resolves rather than rejects. The renderer's fallback path is the
   * common case — a browser, or a Linux box with no keyring — and an unhandled
   * rejection there would be harder to reason about than a null.
   */
  secrets: {
    /** Whether the OS will actually encrypt. False on some Linux setups. */
    available: () => ipcRenderer.invoke('secrets:available').catch(() => false),

    /** Encrypts and stores a secret. Resolves false if it could not be stored. */
    set: (slot, value) =>
      ipcRenderer.invoke('secrets:set', slot, value).catch(() => false),

    /** Decrypted secret, or null when absent, unavailable or undecryptable. */
    get: (slot) => ipcRenderer.invoke('secrets:get', slot).catch(() => null),

    /** Removes a stored secret. */
    remove: (slot) => ipcRenderer.invoke('secrets:delete', slot).catch(() => false),

    /** Whether a slot holds something. Never the value. */
    has: (slot) => ipcRenderer.invoke('secrets:has', slot).catch(() => false),
  },
});