import type { Account, Category, Installment, Settings, Transaction } from './types'

// Card rule (final-review ruling I7):
// - non-fixed 일시불 (months === 1) card purchases count toward actualOtherSpend in their USE month;
// - installments (months > 1) are card charges by billing month;
// - fixed-category card purchases are skipped everywhere (already inside settings.fixedCosts).

const isLumpSum = (inst: Installment) => inst.months <= 1

export function cardChargesForMonth(
  installments: Installment[],
  categories: Category[],
  txs: Transaction[],
  month: string,
): number {
  const catKind = new Map(categories.filter((c) => !c.deleted).map((c) => [c.id, c.kind]))
  const txById = new Map(txs.map((t) => [t.id, t]))
  let sum = 0
  for (const inst of installments) {
    if (inst.deleted) continue
    if (inst.transactionId) {
      const t = txById.get(inst.transactionId)
      if (t?.categoryId && catKind.get(t.categoryId) === 'fixed') continue
      // a linked 일시불 is counted as other spend in its use month (actualOtherSpend)
      if (t && isLumpSum(inst)) continue
    }
    for (const c of inst.charges) if (c.month === month) sum += c.amount
  }
  return sum
}

export function actualOtherSpend(
  txs: Transaction[],
  accounts: Account[],
  categories: Category[],
  month: string,
  installments: Installment[] = [],
): number {
  const live = accounts.filter((a) => !a.deleted)
  const salary = new Set(live.filter((a) => a.bucket === 'salary').map((a) => a.id))
  const cards = new Set(live.filter((a) => a.kind === 'card').map((a) => a.id))
  const catKind = new Map(categories.filter((c) => !c.deleted).map((c) => [c.id, c.kind]))
  const instById = new Map(installments.filter((i) => !i.deleted).map((i) => [i.id, i]))
  let sum = 0
  for (const t of txs) {
    if (t.deleted || t.date.slice(0, 7) !== month) continue
    const onCard = cards.has(t.accountId)
    if (!salary.has(t.accountId) && !onCard) continue
    const kind = t.categoryId ? catKind.get(t.categoryId) : undefined
    if (t.type === 'expense') {
      if (kind === 'fixed') continue
      if (onCard) {
        const inst = t.installmentId ? instById.get(t.installmentId) : undefined
        if (inst && !isLumpSum(inst)) continue // installment: counted as card charges
      }
      sum += t.amount
    } else if (t.type === 'income' && kind === 'variable') {
      sum -= t.amount // refund
    }
  }
  return Math.max(0, sum)
}

export function monthlyCapacity(
  s: Settings,
  a: { cardCharges: number; otherActual: number },
): number | null {
  if (s.monthlyIncome === null || s.fixedCosts === null || s.dateBudget === null) return null
  return (
    s.monthlyIncome - s.fixedCosts - s.dateBudget - a.cardCharges - Math.max(s.otherBudget ?? 0, a.otherActual)
  )
}
