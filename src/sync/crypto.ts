// End-to-end encryption for the sync payload.
// PBKDF2-HMAC-SHA256 -> AES-256-GCM. No fallbacks to weaker algorithms.

export const DEFAULT_PBKDF2_ITERATIONS = 250000
const MAX_ITERATIONS = 2_000_000
const SALT_LEN = 16
const IV_LEN = 12
const KDF = 'PBKDF2-SHA256'

function bytesToBase64(bytes: Uint8Array): string {
  let bin = ''
  const CHUNK = 0x8000
  for (let i = 0; i < bytes.length; i += CHUNK) {
    bin += String.fromCharCode(...bytes.subarray(i, i + CHUNK))
  }
  return btoa(bin)
}

function base64ToBytes(s: unknown): Uint8Array {
  if (typeof s !== 'string' || s.length === 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(s) || s.length % 4 !== 0) {
    throw new Error('invalid-blob')
  }
  let bin: string
  try {
    bin = atob(s)
  } catch {
    throw new Error('invalid-blob')
  }
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

// Note: importKey/deriveKey failures (e.g. no crypto.subtle in an insecure
// context) propagate unmapped by design; only GCM auth failure maps to 'bad-passphrase'.
// The passphrase is NFC-normalized here (the single shared point) so that
// composed/decomposed Hangul typed on different platforms derives the same key.
// No trimming: that would silently change keys.
async function deriveKey(passphrase: string, salt: Uint8Array, iterations: number): Promise<CryptoKey> {
  const subtle = globalThis.crypto.subtle
  const material = await subtle.importKey('raw', new TextEncoder().encode(passphrase.normalize('NFC')), 'PBKDF2', false, ['deriveKey'])
  return subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt: salt as BufferSource, iterations },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  )
}

export async function encryptJson(
  plain: string,
  passphrase: string,
  opts?: { iterations?: number },
): Promise<string> {
  if (!passphrase) throw new Error('empty-passphrase')
  const iterations = opts?.iterations ?? DEFAULT_PBKDF2_ITERATIONS
  if (!Number.isInteger(iterations) || iterations < 1 || iterations > MAX_ITERATIONS) {
    throw new Error('invalid-iterations')
  }
  const salt = globalThis.crypto.getRandomValues(new Uint8Array(SALT_LEN))
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(IV_LEN))
  const key = await deriveKey(passphrase, salt, iterations)
  const ct = new Uint8Array(
    await globalThis.crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv as BufferSource }, key, new TextEncoder().encode(plain)),
  )
  return JSON.stringify({
    v: 1,
    kdf: KDF,
    iter: iterations,
    salt: bytesToBase64(salt),
    iv: bytesToBase64(iv),
    ct: bytesToBase64(ct),
  })
}

export async function decryptJson(blob: string, passphrase: string): Promise<string> {
  if (!passphrase) throw new Error('empty-passphrase')
  let o: unknown
  try {
    o = JSON.parse(blob)
  } catch {
    throw new Error('invalid-blob')
  }
  if (typeof o !== 'object' || o === null || Array.isArray(o)) throw new Error('invalid-blob')
  const b = o as Record<string, unknown>
  if (b.v !== 1 || b.kdf !== KDF) throw new Error('invalid-blob')
  const iter = b.iter
  if (typeof iter !== 'number' || !Number.isInteger(iter) || iter < 1 || iter > MAX_ITERATIONS) {
    throw new Error('invalid-blob')
  }
  const salt = base64ToBytes(b.salt)
  const iv = base64ToBytes(b.iv)
  const ct = base64ToBytes(b.ct)
  if (salt.length !== SALT_LEN || iv.length !== IV_LEN) throw new Error('invalid-blob')
  const key = await deriveKey(passphrase, salt, iter)
  let plain: ArrayBuffer
  try {
    plain = await globalThis.crypto.subtle.decrypt({ name: 'AES-GCM', iv: iv as BufferSource }, key, ct as BufferSource)
  } catch {
    throw new Error('bad-passphrase')
  }
  return new TextDecoder().decode(plain)
}
