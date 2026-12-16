import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Installment, Transaction } from '../domain/types'
import { LAST_SYNC_KEY } from '../sync/syncService'
import { billingMonth } from '../domain/installments'
import { db } from '../db/db'
import { repo } from '../db/repo'
import { newId } from '../domain/ids'
import { buildSample } from './sampleData'
import { disableSample, enableSample } from './sampleSwitch'

beforeEach(async () => {
  await Promise.all([
    db.accounts, db.categories, db.transactions, db.installments, db.goals, db.holdings, db.settings,
  ].map((t) => t.clear()))
  localStorage.removeItem(LAST_SYNC_KEY)
})
afterEach(() => localStorage.removeItem(LAST_SYNC_KEY))

describe('sample data', () => {
  it('buildSample marks everything isSample', () => {
    const s = buildSample(new Date(2026, 11, 16))
    const all = [s.settings, s.goal, ...s.accounts, ...s.categories, ...s.transactions, ...s.installments, ...s.holdings]
    expect(all.every((r) => r.isSample === true)).toBe(true)
    expect(s.settings.id).toBe('settings')
  })

  it('enable fills settings, disable resets to null', async () => {
    await enableSample()
    expect((await repo.getSettings()).monthlyIncome).toBe(3000000)
    expect((await repo.list('transactions')).length).toBeGreaterThan(0)
    await enableSample()
    const n = (await repo.list('accounts')).length
    expect(n).toBe(5)
    await disableSample()
    const s = await repo.getSettings()
    expect(s.monthlyIncome).toBeNull()
    expect(s.isSample).toBeUndefined()
    expect(await repo.list('accounts')).toHaveLength(0)
    expect(await repo.list('transactions')).toHaveLength(0)
  })

  it('refuses when user settings exist', async () => {
    const s = await repo.getSettings()
    await repo.put('settings', { ...s, monthlyIncome: 3000000 })
    await expect(enableSample()).rejects.toThrow('user-data-exists')
    expect((await repo.getSettings()).monthlyIncome).toBe(3000000)
    expect(await repo.list('accounts')).toHaveLength(0)
  })

  it('refuses when user transactions exist', async () => {
    await repo.put('transactions', {
      id: newId(), updatedAt: 0, deleted: false, date: '2026-12-01', type: 'expense',
      amount: 1000, accountId: 'x', memo: '',
    })
    await expect(enableSample()).rejects.toThrow('user-data-exists')
  })

  it('user transactions survive disable', async () => {
    await enableSample()
    const id = newId()
    await repo.put('transactions', {
      id, updatedAt: 0, deleted: false, date: '2026-12-02', type: 'expense',
      amount: 5000, accountId: 'x', memo: 'mine',
    })
    await disableSample()
    const left = await repo.list('transactions')
    expect(left.map((t) => t.id)).toEqual([id])
  })

  it('I4a: refuses on a device that has synced', async () => {
    localStorage.setItem(LAST_SYNC_KEY, String(Date.now()))
    await expect(enableSample()).rejects.toThrow('synced-device')
    expect(await repo.list('accounts')).toHaveLength(0)
  })

  it('I7: every sample card expense has a linked installment built by the billing rule', () => {
    const s = buildSample(new Date(2026, 11, 16))
    const card = s.accounts.find((a) => a.kind === 'card')!
    const cardTx = s.transactions.filter((t) => t.accountId === card.id && t.type === 'expense')
    expect(cardTx.length).toBeGreaterThan(0)
    for (const t of cardTx) {
      const inst = s.installments.find((i) => i.id === t.installmentId)!
      expect(inst).toBeDefined()
      expect(inst.transactionId).toBe(t.id)
      expect(inst.isSample).toBe(true)
      expect(inst.charges.reduce((a, c) => a + c.amount, 0)).toBe(t.amount)
      expect(inst.charges).toHaveLength(inst.months)
      expect(inst.charges[0].month).toBe(billingMonth(t.date, { closingDay: card.closingDay!, paymentDay: card.paymentDay! }))
    }
  })

  it('disable tombstones sample installments too', async () => {
    await enableSample()
    expect((await repo.list<Installment>('installments')).length).toBeGreaterThan(0)
    await disableSample()
    expect(await repo.list('installments')).toHaveLength(0)
    const all = await repo.list<Installment>('installments', { includeDeleted: true })
    expect(all.length).toBeGreaterThan(0)
    expect(all.every((i) => i.deleted)).toBe(true)
    expect((await repo.list<Transaction>('transactions', { includeDeleted: true })).every((t) => t.deleted)).toBe(true)
  })
})
