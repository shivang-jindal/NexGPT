/**
 * WORKOS desktop — preload bridge.
 *
 * Deliberately tiny. The renderer is an ordinary web app and must stay
 * ordinary: `contextIsolation` is on, `nodeIntegration` is off, and the
 * renderer is sandboxed. The only thing exposed is read-only metadata plus a
 * way to ask whether the backend came up.
 *
 * Nothing here exposes the filesystem, child processes, or the terminal
 * bridge. If a future feature needs one of those, it should go through the
 * backend's own consent-gated API — not through a widening preload surface.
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
});
