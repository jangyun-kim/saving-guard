import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as backup from '@/db/backup'
import { db } from '@/db/db'
import BackupSection from '@/ui/BackupSection'

vi.mock('@/db/backup', async (orig) => {
  const o = await orig<typeof import('@/db/backup')>()
  return { ...o, importAll: vi.fn(o.importAll), exportAll: vi.fn(o.exportAll) }
})

const TABLES = ['accounts', 'categories', 'transactions', 'installments', 'goals', 'holdings', 'settings']
const envelope = (accounts: unknown[]) =>
  JSON.stringify({
    app: 'asset-manager', version: 1, exportedAt: 1,
    tables: Object.fromEntries(TABLES.map((t) => [t, t === 'accounts' ? accounts : []])),
  })
const acc = (id: string, name: string, updatedAt = 50) =>
  ({ id, name, updatedAt, deleted: false, kind: 'cash', openingBalance: 0 })
const fileOf = (text: string) => new File([text], 'b.json', { type: 'application/json' })

// jsdom has no object URLs / downloads: record what would be downloaded instead
let downloads: { name: string; at: number }[] = []
let blobs: Blob[] = []
beforeEach(async () => {
  downloads = []
  blobs = []
  URL.createObjectURL = vi.fn((b: Blob) => { blobs.push(b); return 'blob:x' }) as never
  URL.revokeObjectURL = vi.fn()
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    downloads.push({ name: this.download, at: vi.mocked(backup.importAll).mock.calls.length })
  })
  vi.mocked(backup.importAll).mockClear()
  vi.mocked(backup.exportAll).mockClear()
  await Promise.all(db.tables.map((t) => t.clear()))
  await db.accounts.put(acc('old', '기존', 10) as never)
})

afterEach(() => vi.restoreAllMocks())

describe('BackupSection', () => {
  it('replace requires confirmation before importing', async () => {
    const u = userEvent.setup()
    render(<BackupSection />)
    await u.upload(screen.getByLabelText('가져오기 파일'), fileOf(envelope([acc('n1', '새')])))
    await u.click(screen.getByLabelText('덮어쓰기'))
    await u.click(screen.getByRole('button', { name: '가져오기' }))
    expect(screen.getByText(/현재 데이터가 모두 대체됩니다/)).toBeInTheDocument()
    expect(screen.getByText(/먼저 현재 데이터를 백업 파일로 내려받/)).toBeInTheDocument()
    expect(backup.importAll).not.toHaveBeenCalled()
    expect(await db.accounts.count()).toBe(1)
    await u.click(screen.getByRole('button', { name: '덮어쓰기 진행' }))
    await waitFor(() => expect(backup.importAll).toHaveBeenCalledWith(expect.any(String), 'replace'))
    expect(await screen.findByRole('status')).toHaveTextContent('1건')
    // I5b: the replaced local row is a tombstone now (soft delete), not gone
    expect((await db.accounts.toArray()).filter((a) => !a.deleted).map((a) => a.id)).toEqual(['n1'])
    expect((await db.accounts.get('old'))!.deleted).toBe(true)
  })

  it('merge imports directly and shows count', async () => {
    const u = userEvent.setup()
    render(<BackupSection />)
    await u.upload(screen.getByLabelText('가져오기 파일'), fileOf(envelope([acc('n1', '새'), acc('old', '낡음', 1)])))
    await u.click(screen.getByRole('button', { name: '가져오기' }))
    expect(await screen.findByRole('status')).toHaveTextContent('1건을 가져왔습니다')
    expect(backup.importAll).toHaveBeenCalledWith(expect.any(String), 'merge')
    expect(await db.accounts.count()).toBe(2)
  })

  it('bad files show Korean error and leave data unchanged', async () => {
    const u = userEvent.setup()
    render(<BackupSection />)
    for (const text of ['{nope', JSON.stringify({ app: 'x', version: 1, tables: {} })]) {
      await u.upload(screen.getByLabelText('가져오기 파일'), fileOf(text))
      await u.click(screen.getByRole('button', { name: '가져오기' }))
      expect(await screen.findByRole('alert')).toHaveTextContent(/[가-힣]/)
      expect(await db.accounts.toArray()).toHaveLength(1)
    }
  })

  it('changing file or mode resets the confirm step', async () => {
    const u = userEvent.setup()
    render(<BackupSection />)
    await u.upload(screen.getByLabelText('가져오기 파일'), fileOf(envelope([])))
    await u.click(screen.getByLabelText('덮어쓰기'))
    await u.click(screen.getByRole('button', { name: '가져오기' }))
    await u.click(screen.getByLabelText('병합'))
    expect(screen.queryByText(/현재 데이터가 모두 대체됩니다/)).toBeNull()
    await u.click(screen.getByLabelText('덮어쓰기'))
    await u.click(screen.getByRole('button', { name: '가져오기' }))
    await u.upload(screen.getByLabelText('가져오기 파일'), fileOf(envelope([])))
    expect(screen.queryByText(/현재 데이터가 모두 대체됩니다/)).toBeNull()
  })

  it('failed replace transaction rolls back (poisoned key in last table)', async () => {
    const real = await vi.importActual<typeof import('@/db/backup')>('@/db/backup')
    const before = await real.snapshotAll()
    const snap = await real.snapshotAll()
    snap.accounts = [acc('n1', '새') as never]
    snap.settings = [{ id: { bad: true }, updatedAt: 1, deleted: false } as never]
    await expect(real.applySnapshot(snap)).rejects.toBeTruthy()
    expect(await real.snapshotAll()).toEqual(before)
  })

  it('I5a: replace downloads a safety backup of the current data BEFORE importing', async () => {
    const u = userEvent.setup()
    render(<BackupSection />)
    await u.upload(screen.getByLabelText('가져오기 파일'), fileOf(envelope([acc('n1', '새')])))
    await u.click(screen.getByLabelText('덮어쓰기'))
    await u.click(screen.getByRole('button', { name: '가져오기' }))
    await u.click(screen.getByRole('button', { name: '덮어쓰기 진행' }))
    await waitFor(() => expect(backup.importAll).toHaveBeenCalled())
    expect(downloads).toHaveLength(1)
    expect(downloads[0].name).toMatch(/^asset-manager-before-restore-\d{8}\.json$/)
    expect(downloads[0].at).toBe(0) // clicked before importAll ran
    const saved = JSON.parse(await blobs[0].text())
    expect(saved.tables.accounts.map((a: { id: string }) => a.id)).toEqual(['old'])
  })

  it('I5a: if the safety backup fails, nothing is replaced', async () => {
    vi.mocked(backup.exportAll).mockRejectedValueOnce(new Error('disk'))
    const u = userEvent.setup()
    render(<BackupSection />)
    await u.upload(screen.getByLabelText('가져오기 파일'), fileOf(envelope([acc('n1', '새')])))
    await u.click(screen.getByLabelText('덮어쓰기'))
    await u.click(screen.getByRole('button', { name: '가져오기' }))
    await u.click(screen.getByRole('button', { name: '덮어쓰기 진행' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('현재 데이터를 백업하지 못해 덮어쓰기를 중단했습니다.')
    expect(backup.importAll).not.toHaveBeenCalled()
    expect((await db.accounts.get('old'))!.deleted).toBe(false)
  })

  it('merge does not download anything', async () => {
    const u = userEvent.setup()
    render(<BackupSection />)
    await u.upload(screen.getByLabelText('가져오기 파일'), fileOf(envelope([acc('n1', '새')])))
    await u.click(screen.getByRole('button', { name: '가져오기' }))
    await screen.findByRole('status')
    expect(downloads).toHaveLength(0)
  })

  it('I5a: an invalid file in replace mode fails before any safety download', async () => {
    const u = userEvent.setup()
    render(<BackupSection />)
    await u.upload(screen.getByLabelText('가져오기 파일'), fileOf('{nope'))
    await u.click(screen.getByLabelText('덮어쓰기'))
    await u.click(screen.getByRole('button', { name: '가져오기' }))
    await u.click(screen.getByRole('button', { name: '덮어쓰기 진행' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(/[가-힣]/)
    expect(downloads).toHaveLength(0)
    expect(backup.importAll).not.toHaveBeenCalled()
  })
})
