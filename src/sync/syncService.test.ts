import { beforeEach, describe, expect, it } from 'vitest'
import { db } from '@/db/db'
import { applySnapshot, snapshotAll, type Snapshot } from '@/db/backup'
import { repo } from '@/db/repo'
import { MemoryStore, syncNow, LAST_SYNC_KEY, type RemoteStore } from './syncService'
import { decryptJson } from './crypto'

const PW = 'pw-one'
const IT = 1000
const sync = (store: RemoteStore, passphrase = PW) => syncNow({ store, passphrase, iterations: IT })
const tx = (id: string, memo: string, updatedAt = Date.now()) =>
  ({ id, memo, updatedAt, deleted: false, amount: 1000, date: '2026-12-01', type: 'expense', accountId: 'a' }) as never

// Two devices are simulated with the singleton `db`: each device's state is a saved Snapshot.
// switchTo(x) loads device x's snapshot into the db; park(x) saves the db state as device x.
const parked: Record<string, { snap: Snapshot; lastSync: string | null }> = {}
async function park(name: string) {
  parked[name] = { snap: await snapshotAll(), lastSync: localStorage.getItem(LAST_SYNC_KEY) }
}
async function switchTo(name: string) {
  const p = parked[name]
  await applySnapshot(p.snap)
  if (p.lastSync === null) localStorage.removeItem(LAST_SYNC_KEY)
  else localStorage.setItem(LAST_SYNC_KEY, p.lastSync)
}
const wipe = async () => {
  await Promise.all(db.tables.map((t) => t.clear()))
  localStorage.removeItem(LAST_SYNC_KEY)
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

beforeEach(async () => {
  await wipe()
})

describe('syncNow', () => {
  it('A -> B and B -> A propagate transactions', async () => {
    const store = new MemoryStore()
    await db.transactions.put(tx('t1', 'from A'))
    const r1 = await sync(store)
    expect(r1.firstUpload).toBe(true)
    await park('A')
    await wipe()
    const r2 = await sync(store) // B, empty
    expect(r2).toMatchObject({ firstUpload: false, pulled: 1, pushed: 0 })
    expect((await db.transactions.get('t1')) as never).toMatchObject({ memo: 'from A' })
    await db.transactions.put(tx('t2', 'from B'))
    await sync(store)
    await park('B')
    await switchTo('A')
    await sync(store)
    expect(await db.transactions.get('t2')).toBeTruthy()
  })

  it('concurrent edits: newest wins, loser recorded once even when repeated', async () => {
    const store = new MemoryStore()
    await db.transactions.put(tx('t1', 'base', 1))
    await sync(store)
    await park('A')
    await wipe()
    await sync(store)
    await sleep(5)
    await db.transactions.put(tx('t1', 'B edit', Date.now()))
    await park('B')
    await switchTo('A')
    await sleep(5)
    await db.transactions.put(tx('t1', 'A edit (newer)', Date.now()))
    await sync(store) // A pushes newer
    await park('A')
    await switchTo('B')
    // B's real lastSync (from its own earlier sync) predates both edits
    const r = await sync(store)
    expect(r.conflicts).toBe(1)
    expect(await db.transactions.get('t1')).toMatchObject({ memo: 'A edit (newer)' })
    const rows = await db.conflicts.toArray()
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ table: 'transactions' })
    // repeat sync: no duplicate
    await sync(store)
    expect(await db.conflicts.count()).toBe(1)
  })

  it('tombstone propagates and an older live copy does not resurrect', async () => {
    const store = new MemoryStore()
    await db.transactions.put(tx('t1', 'x', 10))
    await sync(store)
    await park('A')
    await wipe()
    await sync(store)
    await park('B') // B has older live copy
    await switchTo('A')
    await sleep(5)
    await repo.remove('transactions', 't1')
    await sync(store)
    await park('A')
    await switchTo('B')
    await sync(store)
    expect((await db.transactions.get('t1'))?.deleted).toBe(true)
    await sync(store)
    expect((await db.transactions.get('t1'))?.deleted).toBe(true)
    await switchTo('A')
    await sync(store)
    expect((await db.transactions.get('t1'))?.deleted).toBe(true)
  })

  it('wrong passphrase: rejects and nothing changes', async () => {
    const store = new MemoryStore()
    await db.transactions.put(tx('t1', 'x'))
    await sync(store)
    await db.transactions.put(tx('t2', 'local only'))
    const before = JSON.stringify(await snapshotAll())
    const blob = (await store.read())!
    const last = localStorage.getItem(LAST_SYNC_KEY)
    await expect(sync(store, 'wrong')).rejects.toThrow('bad-passphrase')
    expect(JSON.stringify(await snapshotAll())).toBe(before)
    expect(await store.read()).toEqual(blob)
    expect(localStorage.getItem(LAST_SYNC_KEY)).toBe(last)
    expect(await db.conflicts.count()).toBe(0)
  })

  it('corrupted remote: rejects and local unchanged', async () => {
    const store = new MemoryStore()
    await store.write('not-a-valid-blob!!', null)
    await db.transactions.put(tx('t1', 'x'))
    const before = JSON.stringify(await snapshotAll())
    await expect(sync(store)).rejects.toThrow('invalid-blob')
    expect(JSON.stringify(await snapshotAll())).toBe(before)
    expect((await store.read())!.blob).toBe('not-a-valid-blob!!')
  })

  it('valid ciphertext of a non-backup payload: rejects, nothing changes', async () => {
    const { encryptJson } = await import('./crypto')
    const store = new MemoryStore()
    await store.write(await encryptJson('{"hello":1}', PW, { iterations: IT }), null)
    await db.transactions.put(tx('t1', 'x'))
    const before = JSON.stringify(await snapshotAll())
    await expect(sync(store)).rejects.toThrow()
    expect(JSON.stringify(await snapshotAll())).toBe(before)
  })

  it('remote-changed on first write is retried and succeeds', async () => {
    const inner = new MemoryStore()
    let injected = false
    const store: RemoteStore = {
      read: () => inner.read(),
      write: async (blob, v) => {
        if (!injected) {
          injected = true
          // another device uploads between our read and write
          const { encryptJson } = await import('./crypto')
          const other = JSON.stringify({
            app: 'asset-manager', version: 1, exportedAt: 1,
            tables: { accounts: [], categories: [], transactions: [tx('other', 'dev2', 5)], installments: [], goals: [], holdings: [], settings: [] },
          })
          await inner.write(await encryptJson(other, PW, { iterations: IT }), null)
        }
        return inner.write(blob, v)
      },
    }
    await db.transactions.put(tx('t1', 'x'))
    const r = await sync(store)
    expect(r.firstUpload).toBe(false)
    expect(await db.transactions.get('other')).toBeTruthy()
    const final = JSON.parse(await decryptJson((await inner.read())!.blob, PW))
    expect(final.tables.transactions.map((t: { id: string }) => t.id).sort()).toEqual(['other', 't1'])
  })

  it('always remote-changed: exhausts after 3 attempts', async () => {
    let writes = 0
    const inner = new MemoryStore()
    const store: RemoteStore = {
      read: () => inner.read(),
      write: async () => {
        writes++
        throw new Error('remote-changed')
      },
    }
    await db.transactions.put(tx('t1', 'x'))
    await expect(sync(store)).rejects.toThrow('sync-conflict-retry-exhausted')
    expect(writes).toBe(3)
    expect(localStorage.getItem(LAST_SYNC_KEY)).toBeNull()
  })

  it('lastSyncAt advances only after a successful push', async () => {
    const inner = new MemoryStore()
    let fail = true
    const store: RemoteStore = {
      read: () => inner.read(),
      write: async (b, v) => {
        if (fail) throw new Error('drive-http-500')
        return inner.write(b, v)
      },
    }
    await db.transactions.put(tx('t1', 'x'))
    await expect(sync(store)).rejects.toThrow('drive-http-500')
    expect(localStorage.getItem(LAST_SYNC_KEY)).toBeNull()
    fail = false
    await sync(store)
    expect(Number(localStorage.getItem(LAST_SYNC_KEY))).toBeGreaterThan(0)
  })

  it('edit made during the sync window still conflicts later (lastSyncAt = sync start)', async () => {
    const inner = new MemoryStore()
    await db.transactions.put(tx('t1', 'base', 1))
    await sync(inner)
    await park('A')
    await wipe()
    await sync(inner)
    await park('B')
    await switchTo('A')
    let edited = false
    const wrapper: RemoteStore = {
      read: () => inner.read(),
      write: async (b, v) => {
        if (!edited) {
          edited = true
          await sleep(5)
          await db.transactions.put(tx('t1', 'A during sync', Date.now()))
          await sleep(5)
        }
        return inner.write(b, v)
      },
    }
    await db.transactions.put(tx('t2', 'trigger push', Date.now()))
    await sync(wrapper) // A's edit lands after the merge txn, before the push completes
    await park('A')
    await switchTo('B')
    await sleep(5)
    await db.transactions.put(tx('t1', 'B later', Date.now()))
    await sync(inner)
    await park('B')
    await switchTo('A')
    const r = await sync(inner)
    expect(r.conflicts).toBe(1)
    const rows = await db.conflicts.toArray()
    expect((rows[0].lost as { memo: string }).memo).toBe('A during sync')
  })

  it('non-backup plaintext maps to invalid-blob', async () => {
    const { encryptJson } = await import('./crypto')
    const store = new MemoryStore()
    await store.write(await encryptJson('{"hello":1}', PW, { iterations: IT }), null)
    await expect(sync(store)).rejects.toThrow('invalid-blob')
  })

  it('does not lose a record when merge keeps local-only rows', async () => {
    const store = new MemoryStore()
    await db.transactions.put(tx('t1', 'x'))
    await sync(store)
    await db.transactions.put(tx('t2', 'later'))
    const r = await sync(store)
    expect(r).toMatchObject({ pushed: 1, pulled: 0, conflicts: 0 })
  })

  it('I4b: refuses to sync while sample settings are active', async () => {
    const store = new MemoryStore()
    const s = await repo.getSettings()
    await db.settings.put({ ...s, isSample: true, monthlyIncome: 1 })
    await expect(sync(store)).rejects.toThrow('sample-active')
    expect(await store.read()).toBeNull()
    expect(localStorage.getItem(LAST_SYNC_KEY)).toBeNull()
  })

  it('I4b: refuses to sync while any live sample row exists; tombstoned samples are fine', async () => {
    const store = new MemoryStore()
    await db.transactions.put({ ...(tx('s1', 'sample') as object), isSample: true } as never)
    await expect(sync(store)).rejects.toThrow('sample-active')
    await db.transactions.put({ ...(tx('s1', 'sample') as object), isSample: true, deleted: true } as never)
    await expect(sync(store)).resolves.toMatchObject({ firstUpload: true })
  })

  it('I4: a fresh device (default settings) does not overwrite real settings on first sync', async () => {
    const store = new MemoryStore()
    const s = await repo.getSettings()
    await repo.put('settings', { ...s, monthlyIncome: 1234567 })
    await sync(store)
    await park('A')
    await wipe()
    await sleep(5)
    await repo.getSettings() // device B opens the app: default row is created
    await sync(store)
    expect((await repo.getSettings()).monthlyIncome).toBe(1234567)
  })

  it('I4: sample off on an unsynced device does not overwrite real settings later', async () => {
    const { enableSample, disableSample } = await import('@/samples/sampleSwitch')
    const store = new MemoryStore()
    const s = await repo.getSettings()
    await repo.put('settings', { ...s, monthlyIncome: 1234567 })
    await sync(store)
    await park('A')
    await wipe()
    await sleep(5)
    await enableSample()
    await disableSample()
    await sync(store)
    expect((await repo.getSettings()).monthlyIncome).toBe(1234567)
  })
})
