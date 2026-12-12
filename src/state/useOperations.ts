import { create } from 'zustand'

import { DesktopPersistence, isDesktopAvailable } from '../core/desktopPersistence'
import { LocalStoragePersistence } from '../core/persistence'
import { OperationsService } from '../core/service'
import { OperationsStore } from '../core/store'

/**
 * One service instance for the session. The Electron shell provides file-backed
 * persistence; a plain browser falls back to localStorage. The store remains the
 * single source of truth in both cases.
 */
const persistence = isDesktopAvailable() ? new DesktopPersistence() : new LocalStoragePersistence()

export const service = new OperationsService({
  store: new OperationsStore({ persistence }),
})

interface OperationsState {
  version: number
  refresh: () => void
}

export const useOperations = create<OperationsState>((set) => ({
  version: 0,
  refresh: () => set((state) => ({ version: state.version + 1 })),
}))

service.store.subscribe(() => useOperations.getState().refresh())
