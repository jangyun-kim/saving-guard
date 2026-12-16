import { describe, it, expect } from 'vitest'
import { pwaOptions } from '../pwa.config'

const m = pwaOptions.manifest as Record<string, any>

describe('PWA config', () => {
  it('has required manifest fields', () => {
    expect(m.name).toBeTruthy()
    expect(m.short_name).toBeTruthy()
    expect(m.display).toBe('standalone')
    expect(m.lang).toBe('ko')
    expect(m.start_url).toBe('./')
    expect(m.scope).toBe('./')
    expect(m.theme_color).toMatch(/^#/)
    expect(m.background_color).toMatch(/^#/)
  })
  it('has 192 and 512 icons plus a maskable one', () => {
    const sizes = m.icons.map((i: any) => i.sizes)
    expect(sizes).toContain('192x192')
    expect(sizes).toContain('512x512')
    expect(m.icons.some((i: any) => i.purpose === 'maskable')).toBe(true)
  })
  it('never runtime-caches google hosts', () => {
    expect(pwaOptions.registerType).toBe('autoUpdate')
    const wb = pwaOptions.workbox as Record<string, any>
    expect(wb.runtimeCaching ?? []).toEqual([])
    expect(wb.navigateFallback).toBe('index.html')
    const dump = JSON.stringify(pwaOptions)
    for (const h of ['apis.google.com', 'accounts.google.com', 'googleapis.com']) {
      expect(dump).not.toContain(h)
    }
  })
})

import { existsSync, readFileSync } from 'node:fs'
describe('build output (when dist exists)', () => {
  it.skipIf(!existsSync('dist/sw.js'))('sw.js has no google hosts', () => {
    const sw = readFileSync('dist/sw.js', 'utf8')
    expect(sw).not.toMatch(/google/i)
    expect(sw).not.toContain('registerRoute(/')
  })
})
