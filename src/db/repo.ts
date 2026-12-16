import type { Table } from 'dexie'
import { db, type TableName } from './db'
import { touch } from '../domain/ids'
import type { Base, Installment, Settings, Transaction } from '../domain/types'

export const SETTINGS_ID = 'settings'

function tbl(name: TableName): Table<Base, string> {
  return db[name] as unknown as Table<Base, string>
}

export const repo = {
  async put<T extends Base>(table: TableName, r: T): Promise<void> {
    await tbl(table).put(touch({ ...r, deleted: r.deleted ?? false }))
  },

  async remove(table: TableName, id: string): Promise<void> {
    await db.transaction('rw', tbl(table), async () => {
      const cur = await tbl(table).get(id)
      if (cur) await tbl(table).put(touch({ ...cur, deleted: true }))
    })
  },

  async list<T extends Base>(
    table: TableName,
    opts: { includeDeleted?: boolean; includeSample?: boolean } = {},
  ): Promise<T[]> {
    const { includeDeleted = false, includeSample = true } = opts
    const all = (await tbl(table).toArray()) as T[]
    return all.filter((r) => (includeDeleted || !r.deleted) && (includeSample || !r.isSample))
  },

  async getSettings(): Promise<Settings> {
    return db.transaction('rw', db.settings, async () => {
      const cur = await db.settings.get(SETTINGS_ID)
      if (cur && !cur.deleted) return cur
      // updatedAt 0: an empty default must never beat real settings from another device in sync (LWW)
      const fresh: Settings = {
        id: SETTINGS_ID,
        updatedAt: 0,
        deleted: false,
        monthlyIncome: null,
        payday: null,
        fixedCosts: null,
        dateBudget: null,
        otherBudget: null,
        monthlySavingsTarget: null,
        recoveryMonths: 6,
      }
      await db.settings.put(fresh)
      return fresh
    })
  },

  async addPurchase(tx: Transaction, installment?: Installment): Promise<void> {
    await db.transaction('rw', db.transactions, db.installments, async () => {
      await db.transactions.put(touch(tx))
      if (installment) await db.installments.put(touch(installment))
    })
  },

  async removePurchase(tx: Transaction): Promise<void> {
    await db.transaction('rw', db.transactions, db.installments, async () => {
      const cur = await db.transactions.get(tx.id)
      if (cur) await db.transactions.put(touch({ ...cur, deleted: true }))
      if (tx.installmentId) {
        const inst = await db.installments.get(tx.installmentId)
        if (inst) await db.installments.put(touch({ ...inst, deleted: true }))
      }
    })
  },
}
