import { type AppData } from './types'

export interface PersistenceAdapter {
  load(): unknown | null
  save(data: AppData): void
  clear(): void
}

export class MemoryPersistence implements PersistenceAdapter {
  private value: unknown | null = null

  load(): unknown | null {
    return this.value === null ? null : structuredClone(this.value)
  }

  save(data: AppData): void {
    this.value = structuredClone(data)
  }

  clear(): void {
    this.value = null
  }
}

/** Browser persistence. Guarded so the same core can be imported in tests/Node. */
export class LocalStoragePersistence implements PersistenceAdapter {
  constructor(private readonly key = 'nexgpt.operations.v1') {}

  private get storage(): Storage | null {
    return typeof localStorage === 'undefined' ? null : localStorage
  }

  load(): unknown | null {
    const storage = this.storage
    if (!storage) return null
    try {
      const raw = storage.getItem(this.key)
      return raw ? JSON.parse(raw) : null
    } catch (error) {
      console.warn('[nex:storage] stored data was unreadable; starting empty (the next save overwrites it)', error)
      return null
    }
  }

  save(data: AppData): void {
    const storage = this.storage
    if (!storage) return
    storage.setItem(this.key, JSON.stringify(data))
  }

  clear(): void {
    this.storage?.removeItem(this.key)
  }
}
