import { describe, it, expect } from 'vitest'
import { actualOtherSpend, cardChargesForMonth, monthlyCapacity } from './budget'
import type { Account, Category, Installment, Settings, Transaction } from './types'

const base = { updatedAt: 0, deleted: false }
const settings = (o: Partial<Settings> = {}): Settings => ({
  ...base, id: 's', monthlyIncome: 3000000, payday: 25, fixedCosts: 900000,
  dateBudget: 300000, otherBudget: null, monthlySavingsTarget: null, recoveryMonths: 3, ...o,
})
const acct = (id: string, bucket?: Account['bucket']): Account => ({
  ...base, id, name: id, kind: 'checking', bucket, openingBalance: 0,
})
const cat = (id: string, kind: Category['kind']): Category => ({ ...base, id, name: id, kind })
const tx = (o: Partial<Transaction>): Transaction => ({
  ...base, id: Math.random().toString(), date: '2026-12-10', type: 'expense', amount: 0,
  accountId: 'sal', memo: '', ...o,
})

describe('monthlyCapacity', () => {
  it('basic', () => {
    expect(monthlyCapacity(settings(), { cardCharges: 0, otherActual: 0 })).toBe(1800000)
  })
  it('card charges', () => {
    expect(monthlyCapacity(settings(), { cardCharges: 300000, otherActual: 0 })).toBe(1500000)
  })
  it('uses larger of other budget and actual', () => {
    const s = settings({ otherBudget: 200000 })
    expect(monthlyCapacity(s, { cardCharges: 0, otherActual: 50000 })).toBe(1800000 - 200000)
    expect(monthlyCapacity(s, { cardCharges: 0, otherActual: 250000 })).toBe(1800000 - 250000)
  })
  it('null when any input null', () => {
    expect(monthlyCapacity(settings({ monthlyIncome: null }), { cardCharges: 0, otherActual: 0 })).toBeNull()
    expect(monthlyCapacity(settings({ fixedCosts: null }), { cardCharges: 0, otherActual: 0 })).toBeNull()
    expect(monthlyCapacity(settings({ dateBudget: null }), { cardCharges: 0, otherActual: 0 })).toBeNull()
  })
  it('negative allowed', () => {
    expect(monthlyCapacity(settings({ monthlyIncome: 1000000, fixedCosts: 500000, dateBudget: 250000 }), { cardCharges: 300000, otherActual: 0 })).toBe(-50000)
  })
})

describe('actualOtherSpend', () => {
  const accounts = [acct('sal', 'salary'), acct('date', 'date')]
  const cats = [cat('v', 'variable'), cat('f', 'fixed')]
  it('excludes transfers and other buckets', () => {
    const txs = [
      tx({ amount: 30000, categoryId: 'v' }),
      tx({ type: 'transfer', amount: 500000, toAccountId: 'date' }),
      tx({ amount: 20000, accountId: 'date', categoryId: 'v' }),
    ]
    expect(actualOtherSpend(txs, accounts, cats, '2026-12')).toBe(30000)
  })
  it('variable income refund reduces spend', () => {
    const txs = [
      tx({ amount: 30000, categoryId: 'v' }),
      tx({ type: 'income', amount: 10000, categoryId: 'v' }),
    ]
    expect(actualOtherSpend(txs, accounts, cats, '2026-12')).toBe(20000)
  })
  it('excludes fixed, deleted, other months; clamps at 0', () => {
    const txs = [
      tx({ amount: 99999, categoryId: 'f' }),
      tx({ amount: 5000, categoryId: 'v', deleted: true }),
      tx({ amount: 7000, categoryId: 'v', date: '2026-11-30' }),
      tx({ type: 'income', amount: 10000, categoryId: 'v' }),
    ]
    expect(actualOtherSpend(txs, accounts, cats, '2026-12')).toBe(0)
  })
})

describe('cardChargesForMonth', () => {
  const cats = [cat('v', 'variable'), cat('f', 'fixed')]
  const inst = (id: string, transactionId: string | undefined, amount: number): Installment => ({
    ...base, id, accountId: 'card', transactionId, total: amount * 2, months: 2,
    charges: [{ month: '2026-12', amount }, { month: '2027-01', amount }],
  })
  it('skips fixed-category installments', () => {
    const txs = [tx({ id: 't1', categoryId: 'v' }), tx({ id: 't2', categoryId: 'f' })]
    const list = [inst('a', 't1', 100000), inst('b', 't2', 50000), inst('c', undefined, 20000),
      { ...inst('d', 't1', 9999), deleted: true }]
    expect(cardChargesForMonth(list, cats, txs, '2026-12')).toBe(120000)
    expect(cardChargesForMonth(list, cats, txs, '2026-11')).toBe(0)
  })
})

describe('I7: card 일시불 counts as other spend in its use month', () => {
  const card: Account = { ...base, id: 'card', name: 'card', kind: 'card', openingBalance: 0, closingDay: 15, paymentDay: 25 }
  const accounts = [acct('sal', 'salary'), acct('date', 'date'), card]
  const cats = [cat('v', 'variable'), cat('f', 'fixed')]
  const lump = (id: string, txId: string, month: string, amount: number, months = 1): Installment => ({
    ...base, id, accountId: 'card', transactionId: txId, total: amount, months,
    charges: Array.from({ length: months }, (_, k) => ({
      month: k === 0 ? month : `2027-${String(k).padStart(2, '0')}`, amount: amount / months,
    })),
  })

  it('non-fixed 일시불 card purchase: in otherActual of use month, not a card charge', () => {
    const t = tx({ id: 't1', accountId: 'card', amount: 45000, categoryId: 'v', date: '2026-12-20', installmentId: 'i1' })
    const i = lump('i1', 't1', '2027-01', 45000) // billed next month
    expect(actualOtherSpend([t], accounts, cats, '2026-12', [i])).toBe(45000)
    expect(cardChargesForMonth([i], cats, [t], '2027-01')).toBe(0)
    expect(actualOtherSpend([t], accounts, cats, '2027-01', [i])).toBe(0)
  })

  it('installment (months>1) stays a card charge and is not other spend', () => {
    const t = tx({ id: 't2', accountId: 'card', amount: 600000, categoryId: 'v', installmentId: 'i2' })
    const i = lump('i2', 't2', '2026-12', 600000, 3)
    expect(actualOtherSpend([t], accounts, cats, '2026-12', [i])).toBe(0)
    expect(cardChargesForMonth([i], cats, [t], '2026-12')).toBe(200000)
  })

  it('fixed-category card charges are skipped everywhere', () => {
    const t = tx({ id: 't3', accountId: 'card', amount: 50000, categoryId: 'f', installmentId: 'i3' })
    const i = lump('i3', 't3', '2026-12', 50000)
    expect(actualOtherSpend([t], accounts, cats, '2026-12', [i])).toBe(0)
    expect(cardChargesForMonth([i], cats, [t], '2026-12')).toBe(0)
  })

  it('card expense without an installment row counts as 일시불 other spend', () => {
    const t = tx({ id: 't4', accountId: 'card', amount: 7000, categoryId: 'v' })
    expect(actualOtherSpend([t], accounts, cats, '2026-12', [])).toBe(7000)
  })

  it('a refund (income + variable category) on the card reduces other spend', () => {
    const t = tx({ id: 't5', accountId: 'card', amount: 45000, categoryId: 'v', installmentId: 'i5' })
    const r = tx({ id: 't6', accountId: 'card', type: 'income', amount: 15000, categoryId: 'v' })
    expect(actualOtherSpend([t, r], accounts, cats, '2026-12', [lump('i5', 't5', '2027-01', 45000)])).toBe(30000)
  })

  it('capacity: 일시불 within otherBudget does not reduce capacity twice', () => {
    const s = settings({ otherBudget: 150000 })
    const t = tx({ id: 't7', accountId: 'card', amount: 45000, categoryId: 'v', installmentId: 'i7' })
    const i = lump('i7', 't7', '2026-12', 45000)
    const cardCharges = cardChargesForMonth([i], cats, [t], '2026-12')
    const otherActual = actualOtherSpend([t], accounts, cats, '2026-12', [i])
    expect(monthlyCapacity(s, { cardCharges, otherActual })).toBe(1800000 - 150000)
  })
})
