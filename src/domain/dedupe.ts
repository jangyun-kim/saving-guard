import type { Transaction } from './types'

export function findDuplicate(
  existing: Transaction[],
  t: { date: string; amount: number; accountId: string },
): Transaction | null {
  return (
    existing.find(
      (e) => !e.deleted && e.date === t.date && e.amount === t.amount && e.accountId === t.accountId,
    ) ?? null
  )
}
