import { db } from '@/db/db'
import { APP, TABLES, VERSION, parseBackup, snapshotAll, type Snapshot } from '@/db/backup'
import type { Base } from '@/domain/types'
import { newId } from '@/domain/ids'
import { decryptJson, encryptJson } from './crypto'
import { mergeSnapshots } from './merge'

export const LAST_SYNC_KEY = 'sync-last-at'
const MAX_ATTEMPTS = 3

export interface RemoteStore {
  read(): Promise<{ blob: string; version: string } | null>
  /** Must throw Error('remote-changed') if the remote version differs from expectedVersion (null = expect no file). */
  write(blob: string, expectedVersion: string | null): Promise<void>
}

export class MemoryStore implements RemoteStore {
  private cur: { blob: string; version: number } | null = null
  async read() {
    return this.cur ? { blob: this.cur.blob, version: String(this.cur.version) } : null
  }
  async write(blob: string, expectedVersion: string | null) {
    const curV = this.cur ? String(this.cur.version) : null
    if (curV !== expectedVersion) throw new Error('remote-changed')
    this.cur = { blob, version: (this.cur?.version ?? 0) + 1 }
  }
}

export interface SyncResult {
  pulled: number
  pushed: number
  conflicts: number
  firstUpload: boolean
}

const canon = (v: unknown): string =>
  JSON.stringify(v, (_k, val) =>
    val && typeof val === 'object' && !Array.isArray(val)
      ? Object.fromEntries(Object.keys(val).sort().map((k) => [k, (val as Record<string, unknown>)[k]]))
      : val,
  )

/** Number of records in `a` that are absent from or differ in `b`. */
function countDiff(a: Snapshot, b: Snapshot): number {
  let n = 0
  for (const t of TABLES) {
    const m = new Map((b[t] ?? []).map((r) => [r.id, canon(r)]))
    for (const r of a[t] ?? []) if (m.get(r.id) !== canon(r)) n++
  }
  return n
}

const envelope = (tables: Snapshot) => JSON.stringify({ app: APP, version: VERSION, exportedAt: Date.now(), tables })

const lastSyncAt = () => {
  const n = Number(localStorage.getItem(LAST_SYNC_KEY))
  return Number.isFinite(n) && n > 0 ? n : 0
}

/** Sample data must never reach other devices (its settings row would replace the real one). */
async function assertNoSample(): Promise<void> {
  const snap = await snapshotAll()
  for (const t of TABLES) {
    if (snap[t].some((r) => r.isSample && !r.deleted)) throw new Error('sample-active')
  }
}

async function attempt(
  store: RemoteStore,
  passphrase: string,
  iterations: number | undefined,
): Promise<SyncResult> {
  await assertNoSample()
  const enc = (plain: string) => encryptJson(plain, passphrase, iterations ? { iterations } : undefined)
  // Captured BEFORE reading: edits made during the sync window keep updatedAt > lastSyncAt.
  const syncStart = Date.now()
  const remote = await store.read()

  if (!remote) {
    const local = await snapshotAll()
    await store.write(await enc(envelope(local)), null)
    localStorage.setItem(LAST_SYNC_KEY, String(syncStart))
    return { pulled: 0, pushed: TABLES.reduce((a, t) => a + local[t].length, 0), conflicts: 0, firstUpload: true }
  }

  // Decrypt + validate BEFORE touching anything: failures here change nothing.
  const plain = await decryptJson(remote.blob, passphrase)
  let remoteSnap: Snapshot
  try {
    remoteSnap = parseBackup(plain)
  } catch {
    throw new Error('invalid-blob')
  }

  // Read local, merge and write the winners in ONE transaction so concurrent local edits are never lost.
  const { merged, pulled, conflicts } = await db.transaction('rw', [...TABLES.map((t) => db.table(t)), db.conflicts], async () => {
    const local = await snapshotAll()
    const res = mergeSnapshots(local, remoteSnap, { lastSyncAt: lastSyncAt() })
    for (const t of TABLES) {
      const before = new Map(local[t].map((r) => [r.id, canon(r)]))
      const changed = res.merged[t].filter((r: Base) => before.get(r.id) !== canon(r))
      if (changed.length) await db.table(t).bulkPut(changed)
    }
    const existing = await db.conflicts.toArray()
    let added = 0
    for (const c of res.conflicts) {
      const ts = (c.lost as Base).updatedAt
      const dup = existing.some((e) => e.table === c.table && (e.lost as Base | null)?.id === c.id && (e.lost as Base).updatedAt === ts)
      if (dup) continue
      await db.conflicts.put({ id: newId(), table: c.table, lost: c.lost, at: Date.now() })
      added++
    }
    return { merged: res.merged, pulled: countDiff(res.merged, local), conflicts: added }
  })

  const pushed = countDiff(merged, remoteSnap)
  await store.write(await enc(envelope(merged)), remote.version)
  localStorage.setItem(LAST_SYNC_KEY, String(syncStart))
  return { pulled, pushed, conflicts, firstUpload: false }
}

export async function syncNow(a: { store: RemoteStore; passphrase: string; iterations?: number }): Promise<SyncResult> {
  if (!a.passphrase) throw new Error('empty-passphrase')
  for (let i = 1; ; i++) {
    try {
      return await attempt(a.store, a.passphrase, a.iterations)
    } catch (e) {
      if (!(e instanceof Error) || e.message !== 'remote-changed') throw e
      if (i >= MAX_ATTEMPTS) throw new Error('sync-conflict-retry-exhausted')
    }
  }
}
