/** Identifiers and idempotency helpers. No security assumptions are made here. */

let fallbackCounter = 0

export function newId(prefix: string): string {
  const candidate =
    typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.randomUUID === 'function'
      ? globalThis.crypto.randomUUID()
      : `${Date.now().toString(36)}-${(fallbackCounter++).toString(36)}`
  return `${prefix}_${candidate}`
}

/**
 * A stable key for one logical operation. Reusing the key must never produce a
 * second external side effect (delivery, stock adjustment, export).
 */
export function idempotencyKey(scope: string, ...parts: string[]): string {
  return `${scope}:${parts.join('|')}`
}

/** Deterministic 32-bit checksum used only to detect accidental backup corruption. */
export function checksum(value: unknown): string {
  const text = JSON.stringify(value)
  let hash = 0x811c9dc5
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193)
  }
  return (hash >>> 0).toString(16).padStart(8, '0')
}
