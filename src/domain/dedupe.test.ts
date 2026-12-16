import { describe, it, expect } from 'vitest'
import { findDuplicate } from './dedupe'
import type { Transaction } from './types'

const t = (o: Partial<Transaction> = {}): Transaction => ({
  id: 'a', updatedAt: 0, deleted: false, date: '2026-12-10', type: 'expense', amount: 5000,
  accountId: 'x', memo: '', ...o,
})
const q = { date: '2026-12-10', amount: 5000, accountId: 'x' }

describe('findDuplicate', () => {
  it('returns same date/amount/account', () => {
    const e = t()
    expect(findDuplicate([e], q)).toBe(e)
  })
  it('null when amount differs', () => {
    expect(findDuplicate([t({ amount: 5001 })], q)).toBeNull()
  })
  it('null when date or account differs', () => {
    expect(findDuplicate([t({ date: '2026-12-11' }), t({ accountId: 'y' })], q)).toBeNull()
  })
  it('ignores deleted', () => {
    expect(findDuplicate([t({ deleted: true })], q)).toBeNull()
  })
})
