/** File-backed persistence supplied by the Electron preload bridge. */

import type { PersistenceAdapter } from './persistence'
import type { AppData } from './types'
import type { NexDesktopAPI } from './desktop'

export function isDesktopAvailable(): boolean {
  return typeof window !== 'undefined' && window.nexDesktop?.isDesktop === true
}

export class DesktopPersistence implements PersistenceAdapter {
  private get bridge(): NexDesktopAPI | undefined {
    return typeof window === 'undefined' ? undefined : window.nexDesktop
  }

  load(): unknown | null {
    try {
      return this.bridge?.loadSync() ?? null
    } catch {
      return null
    }
  }

  save(data: AppData): void {
    this.bridge?.saveSync(data)
  }

  clear(): void {
    this.bridge?.clearSync()
  }
}