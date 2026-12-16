import { db, type TableName } from './db'
import type { Base } from '../domain/types'
import { isValidDate } from '../domain/dates'
import { MAX_AMOUNT } from '../domain/money'

export type Snapshot = Record<TableName, Base[]>

export const TABLES: TableName[] = ['accounts', 'categories', 'transactions', 'installments', 'goals', 'holdings', 'settings']
export const APP = 'asset-manager'
export const VERSION = 1

const tableOf = (n: TableName) => db.table<Base, string>(n)

export async function snapshotAll(): Promise<Snapshot> {
  const entries = await Promise.all(TABLES.map(async (n) => [n, await tableOf(n).toArray()] as const))
  return Object.fromEntries(entries) as Snapshot
}

/** Raw clear + put of every table. Test/dev helper only — the app restores with replaceSnapshot. */
export async function applySnapshot(s: Snapshot): Promise<void> {
  await db.transaction('rw', TABLES.map(tableOf), async () => {
    for (const n of TABLES) {
      await tableOf(n).clear()
      await tableOf(n).bulkPut(s[n] ?? [])
    }
  })
}

/**
 * Restore a snapshot without hard deletes: incoming rows are stamped updatedAt = max(row, now) and
 * local rows missing from the snapshot become tombstones, so the next sync spreads the restore
 * instead of half-undoing it. Runs in one transaction (all or nothing).
 */
export async function replaceSnapshot(s: Snapshot): Promise<void> {
  const now = Date.now()
  await db.transaction('rw', TABLES.map(tableOf), async () => {
    for (const n of TABLES) {
      const t = tableOf(n)
      const incoming = s[n] ?? []
      const keep = new Set(incoming.map((r) => r.id))
      const gone = (await t.toArray())
        .filter((r) => !keep.has(r.id) && !r.deleted)
        .map((r) => ({ ...r, deleted: true, updatedAt: Math.max(r.updatedAt, now) }))
      await t.bulkPut([...incoming.map((r) => ({ ...r, updatedAt: Math.max(r.updatedAt, now) })), ...gone])
    }
  })
}

export async function exportAll(): Promise<string> {
  return JSON.stringify({ app: APP, version: VERSION, exportedAt: Date.now(), tables: await snapshotAll() })
}

type Row = Record<string, unknown>
type Check = (r: Row) => string | null // returns the bad field name, or null

const isInt = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v)
const str = (v: unknown) => typeof v === 'string'
const optStr = (v: unknown) => v === undefined || typeof v === 'string'
const oneOf = (v: unknown, xs: readonly unknown[]) => xs.includes(v)
const amount = (v: unknown) => isInt(v) && v >= 1 && v <= MAX_AMOUNT // same bounds as parseAmount
const money0 = (v: unknown) => isInt(v) && v >= 0 && v <= MAX_AMOUNT
const nullableMoney0 = (v: unknown) => v === null || money0(v)
const day = (v: unknown) => isInt(v) && v >= 1 && v <= 31
const date = (v: unknown) => typeof v === 'string' && isValidDate(v)
const ym = (v: unknown) => typeof v === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(v)

const first = (pairs: [string, boolean][]): string | null => pairs.find(([, ok]) => !ok)?.[0] ?? null

const CHECKS: Record<TableName, Check> = {
  accounts: (r) => first([
    ['name', str(r.name)],
    ['kind', oneOf(r.kind, ['checking', 'card', 'investment', 'cash'])],
    ['bucket', r.bucket === undefined || oneOf(r.bucket, ['salary', 'fixed', 'date'])],
    ['openingBalance', isInt(r.openingBalance) && Math.abs(r.openingBalance as number) <= MAX_AMOUNT],
    ['closingDay', r.closingDay === undefined || day(r.closingDay)],
    ['paymentDay', r.paymentDay === undefined || day(r.paymentDay)],
  ]),
  categories: (r) => first([['name', str(r.name)], ['kind', oneOf(r.kind, ['fixed', 'variable', 'income'])]]),
  transactions: (r) => first([
    ['date', date(r.date)],
    ['type', oneOf(r.type, ['income', 'expense', 'transfer'])],
    ['amount', amount(r.amount)],
    ['accountId', str(r.accountId)],
    ['memo', r.memo === undefined || str(r.memo)],
    ['toAccountId', optStr(r.toAccountId)],
    ['categoryId', optStr(r.categoryId)],
    ['installmentId', optStr(r.installmentId)],
  ]),
  installments: (r) => first([
    ['accountId', str(r.accountId)],
    ['transactionId', optStr(r.transactionId)],
    ['total', amount(r.total)],
    ['months', isInt(r.months) && (r.months as number) >= 1],
    ['charges', Array.isArray(r.charges) &&
      (r.charges as unknown[]).every((c) => !!c && typeof c === 'object' && ym((c as Row).month) && money0((c as Row).amount))],
  ]),
  goals: (r) => first([
    ['name', str(r.name)],
    ['targetAmount', nullableMoney0(r.targetAmount)],
    ['targetDate', r.targetDate === null || date(r.targetDate)],
    ['startDate', r.startDate === null || r.startDate === undefined || date(r.startDate)],
  ]),
  holdings: (r) => first([['name', str(r.name)], ['valuation', money0(r.valuation)], ['accountId', optStr(r.accountId)]]),
  settings: (r) => first([
    ['monthlyIncome', nullableMoney0(r.monthlyIncome)],
    ['payday', r.payday === null || day(r.payday)],
    ['fixedCosts', nullableMoney0(r.fixedCosts)],
    ['dateBudget', nullableMoney0(r.dateBudget)],
    ['otherBudget', nullableMoney0(r.otherBudget)],
    ['monthlySavingsTarget', nullableMoney0(r.monthlySavingsTarget)],
    ['recoveryMonths', oneOf(r.recoveryMonths, [3, 6, 12])],
  ]),
}

/** Validates a backup/sync envelope down to each record body. This is also the only gate for sync blobs. */
export function parseBackup(json: string): Snapshot {
  let o: unknown
  try {
    o = JSON.parse(json)
  } catch {
    throw new Error('올바른 JSON 파일이 아닙니다.')
  }
  const r = o as { app?: unknown; version?: unknown; tables?: unknown } | null
  if (!r || typeof r !== 'object' || r.app !== APP) throw new Error('이 앱의 백업 파일이 아닙니다.')
  if (r.version !== VERSION) throw new Error('지원하지 않는 백업 버전입니다.')
  const t = r.tables as Record<string, unknown> | null
  if (!t || typeof t !== 'object') throw new Error('백업 데이터가 올바르지 않습니다.')
  const out = {} as Snapshot
  for (const n of TABLES) {
    const rows = t[n]
    if (!Array.isArray(rows)) throw new Error(`백업 데이터가 올바르지 않습니다: ${n} 목록이 없습니다.`)
    rows.forEach((x, i) => {
      const b = x as Partial<Base> | null
      if (!b || typeof b !== 'object' || typeof b.id !== 'string' || typeof b.updatedAt !== 'number' ||
          !Number.isFinite(b.updatedAt) || typeof b.deleted !== 'boolean') {
        throw new Error(`백업 데이터가 올바르지 않습니다: ${n}에 잘못된 기록이 있습니다 (${n} ${i + 1}번째).`)
      }
      const bad = CHECKS[n](x as Row)
      if (bad) throw new Error(`백업 데이터가 올바르지 않습니다: ${n} ${i + 1}번째 기록의 ${bad} 값이 잘못되었습니다.`)
    })
    out[n] = rows as Base[]
  }
  return out
}

export async function importAll(json: string, mode: 'replace' | 'merge'): Promise<{ imported: number }> {
  const incoming = parseBackup(json)
  if (mode === 'replace') {
    await replaceSnapshot(incoming)
    return { imported: TABLES.reduce((a, n) => a + incoming[n].length, 0) }
  }
  let imported = 0
  await db.transaction('rw', TABLES.map(tableOf), async () => {
    for (const n of TABLES) {
      const t = tableOf(n)
      const toPut: Base[] = []
      for (const rec of incoming[n]) {
        const cur = await t.get(rec.id)
        if (!cur || rec.updatedAt > cur.updatedAt) toPut.push(rec)
      }
      await t.bulkPut(toPut)
      imported += toPut.length
    }
  })
  return { imported }
}
