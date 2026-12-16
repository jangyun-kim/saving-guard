import { db } from '../db/db'
import { SETTINGS_ID } from '../db/repo'
import { touch } from '../domain/ids'
import type { Base, Settings } from '../domain/types'
import { buildSample } from './sampleData'

const NUMERIC_KEYS = [
  'monthlyIncome', 'payday', 'fixedCosts', 'dateBudget', 'otherBudget', 'monthlySavingsTarget',
] as const

const DATA_TABLES = [db.accounts, db.categories, db.transactions, db.installments, db.goals, db.holdings]

async function userDataExists(): Promise<boolean> {
  for (const t of DATA_TABLES) {
    const rows = (await t.toArray()) as Base[]
    if (rows.some((r) => !r.isSample && !r.deleted)) return true
  }
  const s = await db.settings.get(SETTINGS_ID)
  return !!s && !s.deleted && !s.isSample && NUMERIC_KEYS.some((k) => s[k] !== null && s[k] !== undefined)
}

/** Same key as sync/syncService LAST_SYNC_KEY (kept literal to avoid importing the sync stack). */
const LAST_SYNC_KEY = 'sync-last-at'

function hasSynced(): boolean {
  try {
    const n = Number(localStorage.getItem(LAST_SYNC_KEY))
    return Number.isFinite(n) && n > 0
  } catch {
    return false
  }
}

export async function enableSample(): Promise<void> {
  // Sample rows (incl. settings id 'settings') would win LWW on other devices and replace real data.
  if (hasSynced()) throw new Error('synced-device')
  const s = buildSample()
  await db.transaction('rw', [...DATA_TABLES, db.settings], async () => {
    const cur = await db.settings.get(SETTINGS_ID)
    if (cur?.isSample && !cur.deleted) return // already enabled: idempotent
    if (await userDataExists()) throw new Error('user-data-exists')
    await db.settings.put(touch(s.settings))
    await db.goals.bulkPut([touch(s.goal)])
    await db.accounts.bulkPut(s.accounts.map(touch))
    await db.categories.bulkPut(s.categories.map(touch))
    await db.transactions.bulkPut(s.transactions.map(touch))
    await db.installments.bulkPut(s.installments.map(touch))
    await db.holdings.bulkPut(s.holdings.map(touch))
  })
}

export async function disableSample(): Promise<void> {
  await db.transaction('rw', [...DATA_TABLES, db.settings], async () => {
    // Soft-delete (tombstones) so the removal propagates through sync.
    for (const t of DATA_TABLES) {
      const rows = ((await t.toArray()) as Base[]).filter((r) => r.isSample && !r.deleted)
      await (t as unknown as typeof db.accounts).bulkPut(
        rows.map((r) => touch({ ...r, deleted: true })) as never,
      )
    }
    const cur = await db.settings.get(SETTINGS_ID)
    if (cur?.isSample) {
      const fresh: Settings = {
        // updatedAt 0: the reset must not override real settings synced from other devices
        id: SETTINGS_ID, updatedAt: 0, deleted: false,
        monthlyIncome: null, payday: null, fixedCosts: null, dateBudget: null,
        otherBudget: null, monthlySavingsTarget: null, recoveryMonths: 6,
      }
      await db.settings.put(fresh)
    }
  })
}
