import { afterEach, describe, expect, it, vi } from 'vitest'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
  delete (window as { google?: unknown }).google
  vi.resetModules()
})

describe('getGoogleToken (Z6)', () => {
  it('rejects with auth-timeout when the popup never answers', async () => {
    vi.stubEnv('VITE_GOOGLE_CLIENT_ID', 'test-client')
    ;(window as { google?: unknown }).google = {
      accounts: { oauth2: { initTokenClient: () => ({ requestAccessToken: () => {} }) } },
    }
    vi.useFakeTimers()
    const { getGoogleToken, AUTH_TIMEOUT_MS } = await import('./googleAuth')
    expect(AUTH_TIMEOUT_MS).toBe(120_000)
    const p = getGoogleToken()
    const assertion = expect(p).rejects.toThrow('auth-timeout')
    await vi.advanceTimersByTimeAsync(AUTH_TIMEOUT_MS)
    await assertion
  })

  it('a late callback after the timeout does not resolve or cache anything', async () => {
    vi.stubEnv('VITE_GOOGLE_CLIENT_ID', 'test-client')
    let cb: ((r: { access_token?: string }) => void) | null = null
    ;(window as { google?: unknown }).google = {
      accounts: { oauth2: { initTokenClient: (c: { callback: typeof cb }) => { cb = c.callback; return { requestAccessToken: () => {} } } } },
    }
    vi.useFakeTimers()
    const { getGoogleToken, AUTH_TIMEOUT_MS } = await import('./googleAuth')
    const p = getGoogleToken()
    const assertion = expect(p).rejects.toThrow('auth-timeout')
    await vi.advanceTimersByTimeAsync(AUTH_TIMEOUT_MS)
    await assertion
    cb!({ access_token: 'late' })
    // next call must ask again (no cached late token): it starts a new request that we let time out
    const p2 = getGoogleToken()
    const a2 = expect(p2).rejects.toThrow('auth-timeout')
    await vi.advanceTimersByTimeAsync(AUTH_TIMEOUT_MS)
    await a2
  })
})
