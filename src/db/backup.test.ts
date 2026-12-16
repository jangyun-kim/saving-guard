import { beforeEach, describe, expect, it } from 'vitest'
import { db, type TableName } from './db'
import { exportAll, importAll, parseBackup, replaceSnapshot, snapshotAll, type Snapshot } from './backup'
import { MemoryStore, syncNow, LAST_SYNC_KEY } from '@/sync/syncService'

const TABLES: TableName[] = ['accounts', 'categories', 'transactions', 'installments', 'goals', 'holdings', 'settings']
const counts = async () => Promise.all(TABLES.map((t) => db.table(t).count()))

async function seed() {
  await db.accounts.bulkPut([
    { id: 'a1', updatedAt: 10, deleted: false, name: '급여', kind: 'checking', openingBalance: 5 },
    { id: 'a2', updatedAt: 11, deleted: true, isSample: true, name: '샘플', kind: 'cash', openingBalance: 0 },
  ])
  await db.goals.put({ id: 'g1', updatedAt: 12, deleted: false, name: '목표', targetAmount: 100, targetDate: null, startDate: null } as never)
}

beforeEach(async () => {
  await Promise.all(db.tables.map((t) => t.clear()))
})

describe('backup', () => {
  it('export -> clear -> import(replace) restores identical records (updatedAt bumped to now)', async () => {
    await seed()
    const before = await snapshotAll()
    const json = await exportAll()
    await Promise.all(db.tables.map((t) => t.clear()))
    const t0 = Date.now()
    const r = await importAll(json, 'replace')
    expect(r.imported).toBe(3)
    const after = await snapshotAll()
    // I5b: restored rows are stamped >= now so the next sync does not half-undo the restore
    const strip = (s: Snapshot) => Object.fromEntries(Object.entries(s).map(([k, rows]) => [k, rows.map(({ updatedAt: _u, ...x }) => x)]))
    expect(strip(after)).toEqual(strip(before))
    for (const rows of Object.values(after)) for (const x of rows) expect(x.updatedAt).toBeGreaterThanOrEqual(t0)
  })

  it('export envelope', async () => {
    const o = JSON.parse(await exportAll())
    expect(o.app).toBe('asset-manager')
    expect(o.version).toBe(1)
    expect(typeof o.exportedAt).toBe('number')
    expect(Object.keys(o.tables).sort()).toEqual([...TABLES].sort())
  })

  const bad: [string, () => string][] = [
    ['invalid JSON', () => '{nope'],
    ['wrong app', () => JSON.stringify({ app: 'x', version: 1, exportedAt: 1, tables: {} })],
    ['wrong version', () => JSON.stringify({ app: 'asset-manager', version: 2, exportedAt: 1, tables: {} })],
    ['missing deleted', () => JSON.stringify({
      app: 'asset-manager', version: 1, exportedAt: 1,
      tables: Object.fromEntries(TABLES.map((t) => [t, t === 'accounts' ? [{ id: 'z', updatedAt: 1 }] : []])),
    })],
    ['non-array table', () => JSON.stringify({
      app: 'asset-manager', version: 1, exportedAt: 1,
      tables: Object.fromEntries(TABLES.map((t) => [t, t === 'goals' ? {} : []])),
    })],
  ]
  for (const mode of ['replace', 'merge'] as const) {
    for (const [name, mk] of bad) {
      it(`${name} throws and leaves DB untouched (${mode})`, async () => {
        await seed()
        const c0 = await counts()
        await expect(importAll(mk(), mode)).rejects.toThrow(/[가-힣]/)
        expect(await counts()).toEqual(c0)
      })
    }
  }

  it('merge keeps newer updatedAt per id and adds new ids', async () => {
    await seed()
    const snap = await snapshotAll()
    snap.accounts = [
      { id: 'a1', updatedAt: 5, deleted: false, name: '옛날', kind: 'checking', openingBalance: 1 } as never,
      { id: 'a2', updatedAt: 99, deleted: false, name: '새것', kind: 'cash', openingBalance: 0 } as never,
      { id: 'a3', updatedAt: 1, deleted: false, name: '추가', kind: 'cash', openingBalance: 0 } as never,
    ]
    const json = JSON.stringify({ app: 'asset-manager', version: 1, exportedAt: 1, tables: snap })
    const r = await importAll(json, 'merge')
    expect(r.imported).toBe(2)
    expect((await db.accounts.get('a1'))!.name).toBe('급여')
    expect((await db.accounts.get('a2'))!.name).toBe('새것')
    expect((await db.accounts.get('a3'))!.name).toBe('추가')
  })

  it('I5b: replace tombstones local rows missing from the backup instead of clearing them', async () => {
    await seed()
    const json = JSON.stringify({ app: 'asset-manager', version: 1, exportedAt: 1, tables: {
      ...Object.fromEntries(TABLES.map((t) => [t, []])),
      accounts: [{ id: 'a9', updatedAt: 1, deleted: false, name: '복원', kind: 'cash', openingBalance: 0 }],
    } })
    const t0 = Date.now()
    await importAll(json, 'replace')
    const a1 = (await db.accounts.get('a1'))!
    expect(a1.deleted).toBe(true)
    expect(a1.updatedAt).toBeGreaterThanOrEqual(t0)
    expect((await db.goals.get('g1'))!.deleted).toBe(true)
    expect((await db.accounts.get('a9'))!.deleted).toBe(false)
    expect((await db.accounts.get('a2'))!.deleted).toBe(true) // already a tombstone: stays one
  })

  it('I5: restore then sync — the restored state wins over the older remote copy', async () => {
    // device has synced X(v1) and Y; a restore brings back an older X and no Y
    await db.accounts.bulkPut([
      { id: 'x', updatedAt: 100, deleted: false, name: 'X 최신', kind: 'cash', openingBalance: 0 },
      { id: 'y', updatedAt: 100, deleted: false, name: 'Y', kind: 'cash', openingBalance: 0 },
    ])
    const store = new MemoryStore()
    localStorage.removeItem(LAST_SYNC_KEY)
    await syncNow({ store, passphrase: 'p', iterations: 1000 })
    const old = JSON.stringify({ app: 'asset-manager', version: 1, exportedAt: 1, tables: {
      ...Object.fromEntries(TABLES.map((t) => [t, []])),
      accounts: [{ id: 'x', updatedAt: 50, deleted: false, name: 'X 옛날', kind: 'cash', openingBalance: 0 }],
    } })
    await importAll(old, 'replace')
    await syncNow({ store, passphrase: 'p', iterations: 1000 })
    // documented behavior: restored rows and tombstones are newer than the remote copies, so they win;
    // only an edit made on another device AFTER the restore could override them (normal LWW).
    expect((await db.accounts.get('x'))!.name).toBe('X 옛날')
    expect((await db.accounts.get('y'))!.deleted).toBe(true)
    localStorage.removeItem(LAST_SYNC_KEY)
  })

  describe('I5c: per-table body validation', () => {
    const env = (table: TableName, row: Record<string, unknown>) => JSON.stringify({
      app: 'asset-manager', version: 1, exportedAt: 1,
      tables: { ...Object.fromEntries(TABLES.map((t) => [t, []])), [table]: [row] },
    })
    const B = { id: 'r', updatedAt: 1, deleted: false }
    const tx = { ...B, date: '2026-12-01', type: 'expense', amount: 1000, accountId: 'a', memo: '' }
    const cases: [string, TableName, Record<string, unknown>][] = [
      ['amount "abc"', 'transactions', { ...tx, amount: 'abc' }],
      ['amount 1.5', 'transactions', { ...tx, amount: 1.5 }],
      ['amount 0', 'transactions', { ...tx, amount: 0 }],
      ['amount too large', 'transactions', { ...tx, amount: 2e12 }],
      ['bad date', 'transactions', { ...tx, date: '2026-02-31' }],
      ['unknown type', 'transactions', { ...tx, type: 'gift' }],
      ['missing accountId', 'transactions', { ...tx, accountId: undefined }],
      ['account kind', 'accounts', { ...B, name: 'a', kind: 'bank', openingBalance: 0 }],
      ['account bucket', 'accounts', { ...B, name: 'a', kind: 'checking', bucket: 'travel', openingBalance: 0 }],
      ['category kind', 'categories', { ...B, name: 'c', kind: 'other' }],
      ['installment months 0', 'installments', { ...B, accountId: 'a', total: 100, months: 0, charges: [] }],
      ['installment total 1.5', 'installments', { ...B, accountId: 'a', total: 1.5, months: 1, charges: [] }],
      ['installment charge month', 'installments', { ...B, accountId: 'a', total: 100, months: 1, charges: [{ month: '2026-13', amount: 100 }] }],
      ['goal date', 'goals', { ...B, name: 'g', targetAmount: 1, targetDate: 'soon', startDate: null }],
      ['holding valuation', 'holdings', { ...B, name: 'h', valuation: -1 }],
      ['settings recovery', 'settings', { ...B, monthlyIncome: null, payday: null, fixedCosts: null, dateBudget: null, otherBudget: null, monthlySavingsTarget: null, recoveryMonths: 5 }],
      ['settings income 1.5', 'settings', { ...B, monthlyIncome: 1.5, payday: null, fixedCosts: null, dateBudget: null, otherBudget: null, monthlySavingsTarget: null, recoveryMonths: 6 }],
    ]
    it.each(cases)('rejects %s naming table and index', (_n, table, row) => {
      expect(() => parseBackup(env(table, row))).toThrow(new RegExp(`${table} 1번째`))
    })
    it('replace with a bad body leaves the DB untouched', async () => {
      await seed()
      const c0 = await counts()
      await expect(importAll(env('transactions', { ...tx, amount: 'abc' }), 'replace')).rejects.toThrow(/[가-힣]/)
      expect(await counts()).toEqual(c0)
      expect((await db.accounts.get('a1'))!.deleted).toBe(false)
    })
    it('accepts valid bodies of every table', () => {
      const ok = JSON.stringify({ app: 'asset-manager', version: 1, exportedAt: 1, tables: {
        accounts: [{ ...B, name: 'a', kind: 'card', openingBalance: -5, closingDay: 15, paymentDay: 25 }],
        categories: [{ ...B, name: 'c', kind: 'variable', isSample: true }],
        transactions: [{ ...tx, categoryId: 'c', installmentId: 'i' }, { ...tx, id: 't2', type: 'transfer', toAccountId: 'b' }],
        installments: [{ ...B, accountId: 'a', transactionId: 'r', total: 100, months: 2, charges: [{ month: '2026-12', amount: 50 }, { month: '2027-01', amount: 50 }] }],
        goals: [{ ...B, name: 'g', targetAmount: null, targetDate: null, startDate: '2026-12-01' }],
        holdings: [{ ...B, name: 'h', valuation: 0, accountId: 'a' }],
        settings: [{ ...B, monthlyIncome: 1, payday: 25, fixedCosts: 0, dateBudget: 0, otherBudget: null, monthlySavingsTarget: null, recoveryMonths: 12 }],
      } })
      expect(() => parseBackup(ok)).not.toThrow()
    })
  })

  it('replaceSnapshot is all-or-nothing (poisoned key in the last table)', async () => {
    await seed()
    const before = await snapshotAll()
    const snap = await snapshotAll()
    snap.accounts = [{ id: 'n1', updatedAt: 1, deleted: false, name: '새', kind: 'cash', openingBalance: 0 } as never]
    snap.settings = [{ id: { bad: true }, updatedAt: 1, deleted: false } as never]
    await expect(replaceSnapshot(snap)).rejects.toBeTruthy()
    expect(await snapshotAll()).toEqual(before)
  })
})
