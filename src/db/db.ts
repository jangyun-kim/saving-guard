import Dexie, { type Table } from 'dexie'
import type { Account, Category, Goal, Holding, Installment, Settings, Transaction } from '../domain/types'

export interface ConflictRecord {
  id: string
  table: string
  lost: unknown
  at: number
}

export type TableName =
  | 'accounts'
  | 'categories'
  | 'transactions'
  | 'installments'
  | 'goals'
  | 'holdings'
  | 'settings'

class AppDB extends Dexie {
  accounts!: Table<Account, string>
  categories!: Table<Category, string>
  transactions!: Table<Transaction, string>
  installments!: Table<Installment, string>
  goals!: Table<Goal, string>
  holdings!: Table<Holding, string>
  settings!: Table<Settings, string>
  conflicts!: Table<ConflictRecord, string>

  constructor() {
    super('assetManager')
    this.version(1).stores({
      accounts: 'id, updatedAt',
      categories: 'id, updatedAt',
      transactions: 'id, updatedAt, date',
      installments: 'id, updatedAt',
      goals: 'id, updatedAt',
      holdings: 'id, updatedAt',
      settings: 'id, updatedAt',
      conflicts: 'id, updatedAt',
    })
  }
}

export const db = new AppDB()
