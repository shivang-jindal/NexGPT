/**
 * Type definitions for the Electron preload API (nexDesktop).
 * This is the narrow, typed surface exposed to the renderer process.
 */

interface UpdaterProgress {
  bytesPerSecond: number
  percent: number
  total: number
  transferred: number
}

interface UpdaterStatus {
  status: 'checking' | 'available' | 'none' | 'error' | 'downloaded' | 'downloading'
  version?: string
  error?: string
}

interface UpdaterCheckResult {
  available: boolean
  version?: string
  error?: string
}

interface UpdaterDownloadResult {
  ok: boolean
  error?: string
}

interface UpdaterInstallResult {
  ok: boolean
  error?: string
}

interface OpenExternalResult {
  ok: boolean
  error?: string
}

interface NexDesktopAPI {
  isDesktop: boolean

  // Persistence (file-backed, synchronous for simplicity)
  loadSync: () => unknown
  saveSync: (data: unknown) => void
  clearSync: () => void

  // Auto-updater
  updater: {
    check: () => Promise<UpdaterCheckResult>
    download: () => Promise<UpdaterDownloadResult>
    install: () => Promise<UpdaterInstallResult>
    onStatus: (callback: (status: UpdaterStatus) => void) => () => void
    onProgress: (callback: (progress: UpdaterProgress) => void) => () => void
  }

  // External links
  openExternal: (url: string) => Promise<OpenExternalResult>
}

// Global window augmentation
declare global {
  interface Window {
    nexDesktop?: NexDesktopAPI
  }
}

export { NexDesktopAPI }