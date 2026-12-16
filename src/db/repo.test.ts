import { beforeEach, describe, expect, it } from 'vitest'
import { db } from './db'
import { repo } from './repo'
import type { Account, Installment, Transaction } from '../domain/types'

const acc = (o: Partial<Account> = {}): Account => ({
  id: 'a1', updatedAt: 0, deleted: false, name: 'x', kind: 'cash', openingBalance: 0, ...o,
})

beforeEach(async () => {
  await Promise.all(db.tables.map((t) => t.clear()))
})

describe('repo', () => {
  it('getSettings creates null defaults once, even concurrently', async () => {
    const [a, b] = await Promise.all([repo.getSettings(), repo.getSettings()])
    expect(a.id).toBe(b.id)
    expect(await db.settings.count()).toBe(1)
    for (const k of ['monthlyIncome', 'payday', 'fixedCosts', 'dateBudget', 'otherBudget', 'monthlySavingsTarget'] as const) {
      expect(a[k]).toBeNull()
    }
    expect(a.recoveryMonths).toBe(6)
    expect(a.deleted).toBe(false)
  })

  it('put then list, bumps updatedAt', async () => {
    await repo.put('accounts', acc())
    const l = await repo.list<Account>('accounts')
    expect(l).toHaveLength(1)
    expect(l[0].updatedAt).toBeGreaterThan(0)
  })

  it('remove soft-deletes', async () => {
    await repo.put('accounts', acc())
    await repo.remove('accounts', 'a1')
    expect(await repo.list('accounts')).toHaveLength(0)
    const all = await repo.list<Account>('accounts', { includeDeleted: true })
    expect(all[0].deleted).toBe(true)
    await expect(repo.remove('accounts', 'nope')).resolves.toBeUndefined()
    expect(await db.accounts.count()).toBe(1)
  })

  it('includeSample:false excludes samples', async () => {
    await repo.put('accounts', acc({ id: 's', isSample: true }))
    await repo.put('accounts', acc({ id: 'r' }))
    expect(await repo.list('accounts')).toHaveLength(2)
    const l = await repo.list<Account>('accounts', { includeSample: false })
    expect(l.map((x) => x.id)).toEqual(['r'])
  })

  it('addPurchase is atomic', async () => {
    const tx: Transaction = {
      id: 't1', updatedAt: 0, deleted: false, date: '2026-01-01', type: 'expense',
      amount: 100, accountId: 'a1', memo: '', installmentId: 'i1',
    }
    const bad = {
      id: 'i1', updatedAt: 0, deleted: false, accountId: 'a1', total: 100, months: 1,
      charges: [{ month: '2026-01', amount: () => 1 }], // not cloneable -> write fails
    } as unknown as Installment
    await expect(repo.addPurchase(tx, bad)).rejects.toThrow()
    expect(await db.transactions.count()).toBe(0)
    expect(await db.installments.count()).toBe(0)

    await repo.addPurchase(tx, { ...bad, charges: [{ month: '2026-01', amount: 100 }] })
    expect(await db.transactions.count()).toBe(1)
    expect(await db.installments.count()).toBe(1)
  })
})
