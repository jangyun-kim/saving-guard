import { afterEach, describe, expect, it, vi } from 'vitest'
import { DriveStore } from './drive'

type Call = { url: string; method: string; body?: unknown; headers?: Record<string, string> }
function mockFetch(handler: (c: Call) => Response) {
  const calls: Call[] = []
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    const c = { url, method: init?.method ?? 'GET', body: init?.body, headers: init?.headers as Record<string, string> }
    calls.push(c)
    return handler(c)
  }))
  return calls
}
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status })
const store = () => new DriveStore({ getToken: async () => 'tok' })
afterEach(() => vi.unstubAllGlobals())

describe('DriveStore', () => {
  it('read returns null when no file', async () => {
    mockFetch(() => json({ files: [] }))
    expect(await store().read()).toBeNull()
  })

  it('read returns blob and version', async () => {
    const calls = mockFetch((c) => (c.url.includes('alt=media') ? new Response('BLOB') : json({ files: [{ id: 'f1', version: '7' }] })))
    expect(await store().read()).toEqual({ blob: 'BLOB', version: '7' })
    expect(calls[0].url).toContain('spaces=appDataFolder')
    expect(calls[0].headers?.Authorization).toBe('Bearer tok')
  })

  it('write creates when list is empty and expected null', async () => {
    const calls = mockFetch((c) => (c.method === 'POST' ? json({ id: 'n' }) : json({ files: [] })))
    await store().write('B', null)
    const post = calls.find((c) => c.method === 'POST')!
    expect(post.url).toContain('uploadType=multipart')
    expect(String(post.body)).toContain('appDataFolder')
    expect(String(post.body)).toContain('asset-manager.sync.enc')
  })

  it('write updates existing when version matches', async () => {
    const calls = mockFetch((c) => (c.method === 'PATCH' ? json({ id: 'f1' }) : json({ files: [{ id: 'f1', version: '7' }] })))
    await store().write('B', '7')
    const patch = calls.find((c) => c.method === 'PATCH')!
    expect(patch.url).toContain('/upload/drive/v3/files/f1')
    expect(patch.body).toBe('B')
  })

  it('write throws remote-changed on version mismatch and does not upload', async () => {
    const calls = mockFetch(() => json({ files: [{ id: 'f1', version: '8' }] }))
    await expect(store().write('B', '7')).rejects.toThrow('remote-changed')
    await expect(store().write('B', null)).rejects.toThrow('remote-changed')
    expect(calls.every((c) => c.method === 'GET')).toBe(true)
  })

  it('write with expected version but file vanished -> remote-changed', async () => {
    mockFetch(() => json({ files: [] }))
    await expect(store().write('B', '7')).rejects.toThrow('remote-changed')
  })

  it.each([401, 403])('maps %s to drive-auth', async (s) => {
    mockFetch(() => json({}, s))
    await expect(store().read()).rejects.toThrow('drive-auth')
  })

  it('maps other failures to drive-http-<status>', async () => {
    mockFetch(() => json({}, 500))
    await expect(store().read()).rejects.toThrow('drive-http-500')
  })

  it('duplicate files: read and write both use the oldest, no create', async () => {
    const calls = mockFetch((c) =>
      c.url.includes('alt=media') ? new Response('B')
        : c.method === 'PATCH' ? json({})
        : json({ files: [{ id: 'old', version: '3' }, { id: 'new', version: '9' }] }))
    const s = store()
    expect(await s.read()).toEqual({ blob: 'B', version: '3' })
    await s.write('X', '3')
    expect(calls.some((c) => c.method === 'POST')).toBe(false)
    expect(calls.find((c) => c.method === 'PATCH')!.url).toContain('/files/old?')
    expect(calls[0].url).toContain('orderBy=createdTime')
  })

  it('sends Authorization on every request and never puts the token in a URL', async () => {
    const calls = mockFetch((c) =>
      c.method === 'PATCH' || c.method === 'POST' ? json({}) : c.url.includes('alt=media') ? new Response('B') : json({ files: [{ id: 'f', version: '1' }] }))
    const s = store()
    await s.read(); await s.write('X', '1')
    mockFetch((c) => (c.method === 'POST' ? json({}) : json({ files: [] })))
    const calls2 = (await (async () => { const c = mockFetch((x) => (x.method === 'POST' ? json({}) : json({ files: [] }))); await store().write('Y', null); return c })())
    for (const c of [...calls, ...calls2]) {
      expect(c.headers?.Authorization).toBe('Bearer tok')
      expect(c.url).not.toContain('tok')
    }
    expect(calls2.some((c) => c.method === 'POST')).toBe(true)
  })
})
