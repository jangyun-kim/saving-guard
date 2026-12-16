import { describe, expect, it } from 'vitest'
import { categoryAverages, cutSuggestions, detectRecurring, installmentOutstanding, lastNMonths } from './analysis'
import type { Category, Installment, Transaction } from './types'

const base = { updatedAt: 1, deleted: false }
const cats: Category[] = [
  { ...base, id: 'c1', name: '식비', kind: 'variable' },
  { ...base, id: 'c2', name: '구독', kind: 'fixed' },
]
let n = 0
const tx = (date: string, amount: number, o: Partial<Transaction> = {}): Transaction => ({
  ...base, id: `t${n++}`, date, type: 'expense', amount, accountId: 'a1', categoryId: 'c1', memo: '', ...o,
})
const months = ['2026-10', '2026-11', '2026-12']
const food = [tx('2026-10-05', 100000), tx('2026-11-05', 100000), tx('2026-12-05', 160000)]

describe('lastNMonths', () => {
  it('rolls over year', () => {
    expect(lastNMonths('2027-02', 3)).toEqual(['2026-12', '2027-01', '2027-02'])
  })
})

describe('categoryAverages', () => {
  it('computes avg/last/change', () => {
    const r = categoryAverages(food, cats, months)
    expect(r).toEqual([{ categoryId: 'c1', name: '식비', avg: 120000, last: 160000, change: 40000 }])
  })
  it('excludes transfers, income, deleted; uncategorized named', () => {
    const r = categoryAverages([
      ...food,
      tx('2026-12-06', 999999, { type: 'transfer' }),
      // non-refund income (no variable category) is excluded; variable income is a refund (see below)
      tx('2026-12-06', 999999, { type: 'income', categoryId: undefined }),
      tx('2026-12-06', 999999, { deleted: true }),
      tx('2026-12-07', 30000, { categoryId: undefined }),
    ], cats, months)
    expect(r.find((x) => x.categoryId === 'c1')!.last).toBe(160000)
    expect(r.find((x) => x.name === '미분류')!.last).toBe(30000)
  })
  it('empty', () => {
    expect(categoryAverages([], cats, months)).toEqual([])
  })
})

describe('detectRecurring', () => {
  it('includes same memo+amount in 2 months', () => {
    const r = detectRecurring([tx('2026-11-01', 9900, { memo: 'Netflix' }), tx('2026-12-01', 9900, { memo: ' netflix ' })], months)
    expect(r).toEqual([{ memo: 'Netflix', amount: 9900, months: 2 }]) // Z7: first original-cased memo
  })
  it('excludes single month, empty memo, deleted', () => {
    expect(detectRecurring([tx('2026-12-01', 9900, { memo: 'x' })], months)).toEqual([])
    expect(detectRecurring([tx('2026-11-01', 5, { memo: '' }), tx('2026-12-01', 5, { memo: '' })], months)).toEqual([])
    expect(detectRecurring([tx('2026-11-01', 5, { memo: 'a', deleted: true }), tx('2026-12-01', 5, { memo: 'a' })], months)).toEqual([])
  })
  it('empty', () => expect(detectRecurring([], months)).toEqual([]))
})

describe('cutSuggestions', () => {
  it('suggests increased variable categories and recurring, sorted desc', () => {
    const avgs = categoryAverages(food, cats, months)
    const s = cutSuggestions(avgs, [{ memo: 'netflix', amount: 9900, months: 2 }], cats)
    expect(s).toEqual([
      { label: '식비', monthlySaving: 40000, reason: 'increase' },
      { label: 'netflix', monthlySaving: 9900, reason: 'recurring' },
    ])
  })
  it('no suggestion under 20% or for fixed categories', () => {
    expect(cutSuggestions([{ categoryId: 'c1', name: '식비', avg: 100000, last: 119000, change: 19000 }], [], cats)).toEqual([])
    expect(cutSuggestions([{ categoryId: 'c2', name: '구독', avg: 100000, last: 200000, change: 100000 }], [], cats)).toEqual([])
  })
  it('empty', () => expect(cutSuggestions([], [], cats)).toEqual([]))
})

describe('installmentOutstanding', () => {
  it('sums charges from month, ignores deleted', () => {
    const mk = (id: string, deleted = false): Installment => ({
      ...base, id, deleted, accountId: 'a1', total: 0, months: 3,
      charges: [{ month: '2026-12', amount: 100 }, { month: '2027-01', amount: 200 }, { month: '2027-02', amount: 300 }],
    })
    expect(installmentOutstanding([mk('i1'), mk('i2', true)], '2027-01')).toBe(500)
    expect(installmentOutstanding([], '2027-01')).toBe(0)
  })
})

describe('refund netting (C1)', () => {
  it('income with a variable category reduces that category per month, floored at 0', () => {
    const r = categoryAverages([
      ...food,
      tx('2026-12-09', 60000, { type: 'income' }), // refund of food in Dec: 160000 -> 100000
      tx('2026-11-09', 500000, { type: 'income' }), // refund bigger than Nov spend: floored at 0
      tx('2026-12-09', 999999, { type: 'income', categoryId: 'c2' }), // fixed category income ignored
    ], cats, months)
    const food2 = r.find((x) => x.categoryId === 'c1')!
    expect(food2.last).toBe(100000)
    expect(food2.avg).toBe(Math.round((100000 + 0 + 100000) / 3))
  })
  it('refund-only category does not create a row', () => {
    const r = categoryAverages([tx('2026-12-09', 1000, { type: 'income' })], cats, months)
    expect(r).toEqual([])
  })
})
