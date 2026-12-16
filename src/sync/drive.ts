import type { RemoteStore } from './syncService'

const FILE_NAME = 'asset-manager.sync.enc'
const API = 'https://www.googleapis.com/drive/v3/files'
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files'

/**
 * Single encrypted file in the Drive appDataFolder.
 * NOTE: the version check in write() is NOT atomic (check, then upload as two requests);
 * a residual race window remains where a concurrent write by another device can be overwritten.
 */
export class DriveStore implements RemoteStore {
  private chosenId: string | null = null
  constructor(private opts: { getToken: () => Promise<string> }) {}

  private async req(url: string, init: RequestInit = {}): Promise<Response> {
    const token = await this.opts.getToken()
    const res = await fetch(url, { ...init, headers: { ...(init.headers as Record<string, string>), Authorization: `Bearer ${token}` } })
    if (res.status === 401 || res.status === 403) throw new Error('drive-auth')
    if (!res.ok) throw new Error(`drive-http-${res.status}`)
    return res
  }

  private async find(): Promise<{ id: string; version: string } | null> {
    const q = encodeURIComponent(`name='${FILE_NAME}'`)
    const res = await this.req(`${API}?spaces=appDataFolder&orderBy=createdTime&q=${q}&fields=${encodeURIComponent('files(id,version)')}`)
    const body = (await res.json()) as { files?: { id: string; version: string }[] }
    // Oldest file wins deterministically; other same-named files are ignored (never deleted).
    const files = body.files ?? []
    const f = (this.chosenId && files.find((x) => x.id === this.chosenId)) || files[0]
    return f ? { id: f.id, version: String(f.version) } : null
  }

  async read() {
    const f = await this.find() // version first: a newer body than version only causes a harmless retry
    if (!f) return null
    this.chosenId = f.id
    const res = await this.req(`${API}/${f.id}?alt=media`)
    return { blob: await res.text(), version: f.version }
  }

  async write(blob: string, expectedVersion: string | null) {
    const f = await this.find()
    if ((f ? f.version : null) !== expectedVersion) throw new Error('remote-changed')
    if (f) {
      await this.req(`${UPLOAD}/${f.id}?uploadType=media`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'text/plain' },
        body: blob,
      })
      return
    }
    const boundary = 'am' + Math.random().toString(36).slice(2)
    const meta = JSON.stringify({ name: FILE_NAME, parents: ['appDataFolder'] })
    const body =
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n` +
      `--${boundary}\r\nContent-Type: text/plain\r\n\r\n${blob}\r\n--${boundary}--`
    await this.req(`${UPLOAD}?uploadType=multipart`, {
      method: 'POST',
      headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
      body,
    })
  }
}
