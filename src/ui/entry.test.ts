import { describe, expect, it } from 'vitest'
import { isValidDate } from '@/ui/entry'

describe('isValidDate', () => {
  it.each(['2026-12-10', '2024-02-29'])('accepts %s', (d) => expect(isValidDate(d)).toBe(true))
  it.each(['', '2026-02-31', '2026-13-01', '2026-1-1', '2025-02-29'])('rejects %j', (d) =>
    expect(isValidDate(d)).toBe(false))
})

import { buildEntry, categoriesFor, categoryOptionLabel, type EntryInput } from '@/ui/entry'
import type { Account, Category } from '@/domain/types'

const b = { updatedAt: 0, deleted: false }
const accts: Account[] = [
  { ...b, id: 'sal', name: '월급', kind: 'checking', bucket: 'salary', openingBalance: 0 },
  { ...b, id: 'card', name: '카드', kind: 'card', openingBalance: 0, closingDay: 15, paymentDay: 25 },
]
const inp = (o: Partial<EntryInput>): EntryInput => ({
  date: '2026-12-20', type: 'expense', amount: 90000, accountId: 'sal', toAccountId: '', categoryId: 'v', memo: ' m ', months: 1, ...o,
})

describe('buildEntry (I1)', () => {
  it('builds a plain tx for a non-card expense', () => {
    const r = buildEntry(inp({}), accts)
    expect(r.installment).toBeUndefined()
    expect(r.tx).toMatchObject({ date: '2026-12-20', type: 'expense', amount: 90000, accountId: 'sal', categoryId: 'v', memo: 'm', deleted: false })
  })
  it('builds a linked installment for a card expense using billing months', () => {
    const r = buildEntry(inp({ accountId: 'card', months: 3 }), accts)
    expect(r.installment).toBeDefined()
    expect(r.tx.installmentId).toBe(r.installment!.id)
    expect(r.installment!.transactionId).toBe(r.tx.id)
    expect(r.installment!.charges.map((c) => c.month)).toEqual(['2027-01', '2027-02', '2027-03'])
    expect(r.installment!.charges.reduce((a, c) => a + c.amount, 0)).toBe(90000)
  })
  it('throws on invalid input', () => {
    expect(() => buildEntry(inp({ amount: null }), accts)).toThrow()
  })
})

describe('categoriesFor refunds (C1)', () => {
  const cats: Category[] = [
    { ...b, id: 'i', name: '급여', kind: 'income' },
    { ...b, id: 'v', name: '식비', kind: 'variable' },
    { ...b, id: 'f', name: '월세', kind: 'fixed' },
  ]
  it('income may pick income and variable (refund) categories', () => {
    expect(categoriesFor('income', cats).map((c) => c.id)).toEqual(['i', 'v'])
    expect(categoryOptionLabel('income', cats[1])).toBe('식비 — 환불(지출 차감)')
    expect(categoryOptionLabel('income', cats[0])).toBe('급여')
    expect(categoryOptionLabel('expense', cats[1])).toBe('식비')
  })
})
