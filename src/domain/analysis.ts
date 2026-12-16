import type { Category, Installment, Transaction } from './types'

export interface CategoryAvg { categoryId: string; name: string; avg: number; last: number; change: number }
export interface Recurring { memo: string; amount: number; months: number }
export interface CutSuggestion { label: string; monthlySaving: number; reason: 'increase' | 'recurring' }

export const UNCATEGORIZED = '미분류'

export function lastNMonths(endMonth: string, n: number): string[] {
  const [y, m] = endMonth.split('-').map(Number)
  const out: string[] = []
  for (let k = n - 1; k >= 0; k--) {
    const d = new Date(y, m - 1 - k, 1)
    out.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`)
  }
  return out
}

const expenses = (txs: Transaction[]) => txs.filter((t) => !t.deleted && t.type === 'expense')

/**
 * Per-category monthly averages of expenses. Refunds (income with a variable category) are
 * netted per category per month, floored at 0, matching budget.actualOtherSpend.
 */
export function categoryAverages(txs: Transaction[], categories: Category[], months: string[]): CategoryAvg[] {
  if (months.length === 0) return []
  const lastMonth = months[months.length - 1]
  const names = new Map(categories.map((c) => [c.id, c.name]))
  const kinds = new Map(categories.filter((c) => !c.deleted).map((c) => [c.id, c.kind]))
  const acc = new Map<string, { name: string; byMonth: Map<string, number> }>()
  const add = (id: string, month: string, delta: number) => {
    const cur = acc.get(id)!
    cur.byMonth.set(month, (cur.byMonth.get(month) ?? 0) + delta)
  }
  for (const t of expenses(txs)) {
    const month = t.date.slice(0, 7)
    if (!months.includes(month)) continue
    const id = t.categoryId ?? ''
    if (!acc.has(id)) {
      acc.set(id, { name: (t.categoryId && names.get(t.categoryId)) || UNCATEGORIZED, byMonth: new Map() })
    }
    add(id, month, t.amount)
  }
  for (const t of txs) {
    if (t.deleted || t.type !== 'income' || !t.categoryId || kinds.get(t.categoryId) !== 'variable') continue
    const month = t.date.slice(0, 7)
    if (!months.includes(month) || !acc.has(t.categoryId)) continue // refund-only category: no row
    add(t.categoryId, month, -t.amount)
  }
  return [...acc.entries()].map(([categoryId, v]) => {
    let total = 0
    for (const n of v.byMonth.values()) total += Math.max(0, n)
    const last = Math.max(0, v.byMonth.get(lastMonth) ?? 0)
    const avg = Math.round(total / months.length)
    return { categoryId, name: v.name, avg, last, change: last - avg }
  })
}

export function detectRecurring(txs: Transaction[], months: string[]): Recurring[] {
  const groups = new Map<string, { memo: string; amount: number; set: Set<string> }>()
  for (const t of expenses(txs)) {
    const month = t.date.slice(0, 7)
    const original = t.memo.trim()
    const memo = original.toLowerCase()
    if (!memo || !months.includes(month)) continue
    const key = `${memo}\u0000${t.amount}`
    // display the first original-cased memo; group case-insensitively
    const g = groups.get(key) ?? { memo: original, amount: t.amount, set: new Set<string>() }
    g.set.add(month)
    groups.set(key, g)
  }
  return [...groups.values()]
    .filter((g) => g.set.size >= 2)
    .map((g) => ({ memo: g.memo, amount: g.amount, months: g.set.size }))
}

export function cutSuggestions(avgs: CategoryAvg[], recurring: Recurring[], categories?: Category[]): CutSuggestion[] {
  const kinds = new Map((categories ?? []).map((c) => [c.id, c.kind]))
  const out: CutSuggestion[] = []
  for (const a of avgs) {
    // without category info, treat every category as variable
    const variable = !categories || kinds.get(a.categoryId) === 'variable' || !kinds.has(a.categoryId)
    if (variable && a.avg > 0 && a.change >= 0.2 * a.avg) {
      out.push({ label: a.name, monthlySaving: a.change, reason: 'increase' })
    }
  }
  for (const r of recurring) out.push({ label: r.memo, monthlySaving: r.amount, reason: 'recurring' })
  return out.sort((x, y) => y.monthlySaving - x.monthlySaving)
}

export function installmentOutstanding(installments: Installment[], fromMonth: string): number {
  let sum = 0
  for (const i of installments) {
    if (i.deleted) continue
    for (const c of i.charges) if (c.month >= fromMonth) sum += c.amount
  }
  return sum
}
