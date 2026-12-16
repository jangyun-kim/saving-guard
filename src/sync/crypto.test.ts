import { describe, it, expect } from 'vitest'
import { encryptJson, decryptJson, DEFAULT_PBKDF2_ITERATIONS } from './crypto'

const fast = { iterations: 1000 }
const PW = 'correct horse battery'

function b64ToBytes(s: string): Uint8Array {
  return Uint8Array.from(atob(s), (c) => c.charCodeAt(0))
}
function bytesToB64(b: Uint8Array): string {
  let s = ''
  for (const x of b) s += String.fromCharCode(x)
  return btoa(s)
}
async function mutate(blob: string, fn: (o: Record<string, unknown>) => void) {
  const o = JSON.parse(blob)
  fn(o)
  return JSON.stringify(o)
}
function flip(b64: string): string {
  const b = b64ToBytes(b64)
  b[0] ^= 1
  return bytesToB64(b)
}

describe('crypto', () => {
  it('round-trips Korean text', async () => {
    const plain = '{"메모":"자산 관리 앱 ✓"}'
    const blob = await encryptJson(plain, PW, fast)
    expect(await decryptJson(blob, PW)).toBe(plain)
  })

  it('round-trips ~2MB string', async () => {
    const plain = '가나다abc'.repeat(300_000)
    const blob = await encryptJson(plain, PW, fast)
    expect(await decryptJson(blob, PW)).toBe(plain)
  })

  it('round-trips with the default iteration count', { timeout: 30_000 }, async () => {
    expect(DEFAULT_PBKDF2_ITERATIONS).toBe(250000)
    const blob = await encryptJson('hello', PW)
    expect(JSON.parse(blob).iter).toBe(250000)
    expect(await decryptJson(blob, PW)).toBe('hello')
  })

  it('blob format and iter option', async () => {
    const o = JSON.parse(await encryptJson('x', PW, fast))
    expect(o.v).toBe(1)
    expect(o.kdf).toBe('PBKDF2-SHA256')
    expect(o.iter).toBe(1000)
    expect(b64ToBytes(o.salt)).toHaveLength(16)
    expect(b64ToBytes(o.iv)).toHaveLength(12)
  })

  it('differs per encryption and leaks neither plaintext nor passphrase', async () => {
    const plain = 'SECRET-PLAINTEXT-값'
    const a = await encryptJson(plain, PW, fast)
    const b = await encryptJson(plain, PW, fast)
    expect(a).not.toBe(b)
    expect(a).not.toContain('SECRET-PLAINTEXT')
    expect(a).not.toContain(PW)
  })

  it('wrong passphrase -> bad-passphrase', async () => {
    const blob = await encryptJson('x', PW, fast)
    await expect(decryptJson(blob, 'nope')).rejects.toThrow('bad-passphrase')
  })

  it.each(['ct', 'iv', 'salt'])('tampered %s -> bad-passphrase', async (k) => {
    const blob = await encryptJson('some text', PW, fast)
    const t = await mutate(blob, (o) => {
      o[k] = flip(o[k] as string)
    })
    await expect(decryptJson(t, PW)).rejects.toThrow('bad-passphrase')
  })

  it('structurally broken blobs -> invalid-blob', async () => {
    const blob = await encryptJson('x', PW, fast)
    const cases: string[] = [
      'not json',
      '[]',
      'null',
      await mutate(blob, (o) => { o.v = 2 }),
      await mutate(blob, (o) => { o.kdf = 'PBKDF2-SHA1' }),
      await mutate(blob, (o) => { o.iter = 0 }),
      await mutate(blob, (o) => { o.iter = 10_000_000 }),
      await mutate(blob, (o) => { o.iter = 1.5 }),
      await mutate(blob, (o) => { o.iter = '1000' }),
      await mutate(blob, (o) => { o.salt = bytesToB64(new Uint8Array(8)) }),
      await mutate(blob, (o) => { o.iv = bytesToB64(new Uint8Array(16)) }),
      await mutate(blob, (o) => { o.ct = '!!!not base64!!!' }),
      await mutate(blob, (o) => { o.salt = '###' }),
      await mutate(blob, (o) => { delete o.ct }),
      await mutate(blob, (o) => { o.ct = '' }),
    ]
    for (const c of cases) {
      await expect(decryptJson(c, PW)).rejects.toThrow('invalid-blob')
    }
  })

  it('empty passphrase -> empty-passphrase', async () => {
    await expect(encryptJson('x', '', fast)).rejects.toThrow('empty-passphrase')
    const blob = await encryptJson('x', PW, fast)
    await expect(decryptJson(blob, '')).rejects.toThrow('empty-passphrase')
  })

  it('NFC/NFD passphrases are equivalent in both directions', async () => {
    const nfc = '비밀번호'.normalize('NFC')
    const nfd = '비밀번호'.normalize('NFD')
    expect(nfd).not.toBe(nfc)
    expect(await decryptJson(await encryptJson('a', nfd, fast), nfc)).toBe('a')
    expect(await decryptJson(await encryptJson('b', nfc, fast), nfd)).toBe('b')
  })

  it('different or trailing-space passphrase still fails (no trimming)', async () => {
    const blob = await encryptJson('x', '비밀번호', fast)
    await expect(decryptJson(blob, '비밀번호!')).rejects.toThrow('bad-passphrase')
    await expect(decryptJson(blob, '비밀번호 ')).rejects.toThrow('bad-passphrase')
    const sp = await encryptJson('y', '   ', fast)
    expect(await decryptJson(sp, '   ')).toBe('y')
  })

  it.each([0, 1.5, 3_000_000])('encrypt rejects iterations %s', async (n) => {
    await expect(encryptJson('x', PW, { iterations: n })).rejects.toThrow('invalid-iterations')
  })

  it('tampered iter -> bad-passphrase', async () => {
    const blob = await encryptJson('x', PW, fast)
    const t = await mutate(blob, (o) => { o.iter = 1001 })
    await expect(decryptJson(t, PW)).rejects.toThrow('bad-passphrase')
  })
})
