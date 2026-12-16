import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { db } from '@/db/db'
import { MemoryStore, LAST_SYNC_KEY, type RemoteStore } from '@/sync/syncService'
import { encryptJson } from '@/sync/crypto'
import SyncPanel from '@/ui/SyncPanel'

const tx = (id: string, memo: string, updatedAt: number) =>
  ({ id, memo, updatedAt, deleted: false, amount: 1, date: '2026-12-01', type: 'expense', accountId: 'a' }) as never

beforeEach(async () => {
  await Promise.all(db.tables.map((t) => t.clear()))
  localStorage.removeItem(LAST_SYNC_KEY)
})
afterEach(() => {
  delete (window as { Capacitor?: unknown }).Capacitor
})

const failing = (message: string): RemoteStore => ({
  read: async () => { throw new Error(message) },
  write: async () => {},
})
async function runWith(store: RemoteStore) {
  render(<SyncPanel store={store} />)
  await userEvent.type(screen.getByLabelText('동기화 암호'), 'secret')
  await userEvent.click(screen.getByRole('button', { name: '지금 동기화' }))
}

describe('SyncPanel', () => {
  it('sync button disabled without passphrase; password input; warning shown', async () => {
    render(<SyncPanel store={new MemoryStore()} />)
    expect(screen.getByRole('button', { name: '지금 동기화' })).toBeDisabled()
    expect(screen.getByLabelText('동기화 암호')).toHaveAttribute('type', 'password')
    expect(screen.getByText(/암호를 잃어버리면 복구할 수 없습니다/)).toBeInTheDocument()
    expect(screen.getByText(/docs\/setup-google-oauth\.md/)).toBeInTheDocument()
  })

  it('shows summary on success and last sync time', async () => {
    await db.transactions.put(tx('t1', 'x', 5))
    render(<SyncPanel store={new MemoryStore()} />)
    await userEvent.type(screen.getByLabelText('동기화 암호'), 'secret')
    await userEvent.click(screen.getByRole('button', { name: '지금 동기화' }))
    expect(await screen.findByText(/올림 1건 \/ 받음 0건 \/ 충돌 0건/)).toBeInTheDocument()
    expect(localStorage.getItem(LAST_SYNC_KEY)).not.toBeNull()
  })

  it('maps wrong passphrase to Korean error', async () => {
    const store = new MemoryStore()
    await store.write(await encryptJson('{}', 'other', { iterations: 1000 }), null)
    render(<SyncPanel store={store} />)
    await userEvent.type(screen.getByLabelText('동기화 암호'), 'secret')
    await userEvent.click(screen.getByRole('button', { name: '지금 동기화' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('암호가 맞지 않습니다')
  })

  it('restores a conflict record and removes the conflict row', async () => {
    await db.conflicts.put({ id: 'c1', table: 'transactions', lost: tx('t9', '잃은 메모', 5), at: 1 })
    render(<SyncPanel store={new MemoryStore()} />)
    await userEvent.click(await screen.findByRole('button', { name: '복원' }))
    await waitFor(async () => expect(await db.conflicts.count()).toBe(0))
    const r = (await db.transactions.get('t9')) as unknown as { memo: string; updatedAt: number }
    expect(r.memo).toBe('잃은 메모')
    expect(r.updatedAt).toBeGreaterThan(5)
  })

  it('clears a conflict with 지우기', async () => {
    await db.conflicts.put({ id: 'c1', table: 'transactions', lost: tx('t9', 'm', 5), at: 1 })
    render(<SyncPanel store={new MemoryStore()} />)
    await userEvent.click(await screen.findByRole('button', { name: '지우기' }))
    await waitFor(async () => expect(await db.conflicts.count()).toBe(0))
    expect(await db.transactions.get('t9')).toBeUndefined()
  })

  it('restore beats a winner with a FUTURE updatedAt and wins the next sync', async () => {
    const future = Date.now() + 10 * 24 * 3600 * 1000
    await db.transactions.put(tx('t9', 'winner', future))
    await db.conflicts.put({ id: 'c1', table: 'transactions', lost: tx('t9', '잃은 메모', 5), at: 1 })
    render(<SyncPanel store={new MemoryStore()} />)
    await userEvent.click(await screen.findByRole('button', { name: '복원' }))
    await waitFor(async () => expect(await db.conflicts.count()).toBe(0))
    const r = (await db.transactions.get('t9')) as unknown as { memo: string; updatedAt: number }
    expect(r.memo).toBe('잃은 메모')
    expect(r.updatedAt).toBeGreaterThan(future)
    // remote holds the old winner; restored row must win the merge
    const { syncNow } = await import('@/sync/syncService')
    const store = new MemoryStore()
    const saved = await db.transactions.get('t9')
    await db.transactions.put(tx('t9', 'winner', future))
    await syncNow({ store, passphrase: 'p', iterations: 1000 })
    await db.transactions.put(saved as never)
    await syncNow({ store, passphrase: 'p', iterations: 1000 })
    expect(await db.transactions.get('t9')).toMatchObject({ memo: '잃은 메모' })
  })

  it('double-click guard: two synchronous clicks call the store once', async () => {
    const inner = new MemoryStore()
    let reads = 0
    const store: RemoteStore = { read: () => { reads++; return inner.read() }, write: (b, v) => inner.write(b, v) }
    render(<SyncPanel store={store} />)
    await userEvent.type(screen.getByLabelText('동기화 암호'), 'secret')
    const b = screen.getByRole('button', { name: '지금 동기화' })
    b.click(); b.click()
    await screen.findByText(/올림/)
    expect(reads).toBe(1)
  })

  it('I4b: sample data active -> Korean guidance, nothing uploaded', async () => {
    await db.transactions.put({ ...(tx('s', 'x', 5) as object), isSample: true } as never)
    const store = new MemoryStore()
    await runWith(store)
    expect(await screen.findByRole('alert')).toHaveTextContent('샘플 데이터를 끈 뒤 동기화하세요')
    expect(await store.read()).toBeNull()
  })

  it('Z6: auth timeout is mapped to a Korean retry message', async () => {
    await runWith(failing('auth-timeout'))
    expect(await screen.findByRole('alert')).toHaveTextContent('로그인 창이 응답하지 않습니다. 다시 시도해 주세요')
  })

  it('I8: inside the Capacitor app shows the WebView sign-in notice; button stays usable', async () => {
    ;(window as { Capacitor?: unknown }).Capacitor = { isNativePlatform: () => true }
    render(<SyncPanel store={new MemoryStore()} />)
    expect(screen.getByText('앱(APK)에서는 구글 로그인이 차단될 수 있습니다. 동기화는 브라우저/PWA에서 사용하세요.')).toBeInTheDocument()
    await userEvent.type(screen.getByLabelText('동기화 암호'), 'secret')
    expect(screen.getByRole('button', { name: '지금 동기화' })).toBeEnabled()
  })

  it('I8: no APK notice in a normal browser', () => {
    render(<SyncPanel store={new MemoryStore()} />)
    expect(screen.queryByText(/앱\(APK\)에서는/)).not.toBeInTheDocument()
  })
})
