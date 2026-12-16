// Browser-only Google Identity Services token helper. Token is kept in memory only.
const SCOPE = 'https://www.googleapis.com/auth/drive.appdata'
const GSI = 'https://accounts.google.com/gsi/client'

interface TokenResponse { access_token?: string; expires_in?: number; error?: string }
interface TokenClient { requestAccessToken(o?: { prompt?: string }): void }
interface GIS {
  accounts: { oauth2: { initTokenClient(c: {
    client_id: string; scope: string
    callback: (r: TokenResponse) => void
    error_callback?: (e: unknown) => void
  }): TokenClient } }
}

const clientId = (): string => String(import.meta.env.VITE_GOOGLE_CLIENT_ID ?? '')
export const isGoogleConfigured = (): boolean => clientId().trim() !== ''

/** A GIS popup that is closed/blocked may never call back; give up after 2 minutes. */
export const AUTH_TIMEOUT_MS = 120_000

let token: { value: string; expiresAt: number } | null = null
let loading: Promise<void> | null = null

function loadScript(): Promise<void> {
  if ((window as unknown as { google?: GIS }).google?.accounts) return Promise.resolve()
  loading ??= new Promise<void>((res, rej) => {
    const s = document.createElement('script')
    s.src = GSI
    s.async = true
    s.onload = () => res()
    s.onerror = () => { loading = null; rej(new Error('drive-auth')) }
    document.head.appendChild(s)
  })
  return loading
}

/** Forget the cached token (call on 401/drive-auth so the next sync re-authenticates). */
export const clearGoogleToken = (): void => { token = null }

export async function getGoogleToken(): Promise<string> {
  if (token && Date.now() < token.expiresAt - 60_000) return token.value
  if (!isGoogleConfigured()) throw new Error('drive-auth')
  await loadScript()
  const gis = (window as unknown as { google: GIS }).google
  return new Promise<string>((resolve, reject) => {
    let settled = false
    const finish = (fn: () => void) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      fn()
    }
    const timer = setTimeout(() => finish(() => reject(new Error('auth-timeout'))), AUTH_TIMEOUT_MS)
    const client = gis.accounts.oauth2.initTokenClient({
      client_id: clientId(),
      scope: SCOPE,
      callback: (r) => finish(() => {
        if (!r.access_token) return reject(new Error('drive-auth'))
        token = { value: r.access_token, expiresAt: Date.now() + (r.expires_in ?? 3600) * 1000 }
        resolve(r.access_token)
      }),
      error_callback: () => finish(() => reject(new Error('drive-auth'))),
    })
    client.requestAccessToken({ prompt: token ? '' : 'consent' })
  })
}
