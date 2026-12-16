import type { Base } from '@/domain/types'
import type { Snapshot } from '@/db/backup'
import type { TableName } from '@/db/db'

export interface MergeOpts {
  lastSyncAt?: number
}

function canonical(v: unknown): string {
  return JSON.stringify(v, (_k, val) => {
    if (val && typeof val === 'object' && !Array.isArray(val)) {
      const o = val as Record<string, unknown>
      return Object.fromEntries(Object.keys(o).sort().map((k) => [k, o[k]]))
    }
    return val
  })
}

/** Returns [winner, loser]. Commutative: independent of argument order. */
function pick<T extends Base>(a: T, b: T): [T, T] {
  if (a.updatedAt !== b.updatedAt) return a.updatedAt > b.updatedAt ? [a, b] : [b, a]
  return canonical(a) >= canonical(b) ? [a, b] : [b, a]
}

export function mergeRecords<T extends Base>(
  local: T[],
  remote: T[],
  opts: MergeOpts = {},
): { merged: T[]; conflicts: { id: string; lost: T }[] } {
  const lastSyncAt = opts.lastSyncAt ?? 0
  const map = new Map<string, T>()
  const conflicts: { id: string; lost: T }[] = []
  for (const l of local) map.set(l.id, l)
  for (const rm of remote) {
    const l = map.get(rm.id)
    if (!l) {
      map.set(rm.id, rm)
      continue
    }
    const [win, lose] = pick(l, rm)
    map.set(rm.id, win)
    if (l.updatedAt > lastSyncAt && rm.updatedAt > lastSyncAt && canonical(win) !== canonical(lose)) {
      conflicts.push({ id: rm.id, lost: lose })
    }
  }
  const byId = (x: { id: string }, y: { id: string }) => (x.id < y.id ? -1 : x.id > y.id ? 1 : 0)
  return { merged: [...map.values()].sort(byId), conflicts: conflicts.sort(byId) }
}

export function mergeSnapshots(
  local: Snapshot,
  remote: Snapshot,
  opts: MergeOpts = {},
): { merged: Snapshot; conflicts: { table: TableName; id: string; lost: Base }[] } {
  const tables = [...new Set([...Object.keys(local), ...Object.keys(remote)])].sort() as TableName[]
  const merged = {} as Snapshot
  const conflicts: { table: TableName; id: string; lost: Base }[] = []
  for (const t of tables) {
    const res = mergeRecords<Base>(local[t] ?? [], remote[t] ?? [], opts)
    merged[t] = res.merged
    for (const c of res.conflicts) conflicts.push({ table: t, ...c })
  }
  return { merged, conflicts }
}
