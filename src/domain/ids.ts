import type { Base } from './types'

export function newId(): string {
  return crypto.randomUUID()
}

// NOTE: updatedAt is device-clock based (Date.now()); sync assumes every device clock is correct.
export function touch<T extends Base>(r: T): T {
  return { ...r, updatedAt: Date.now() }
}
