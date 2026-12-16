// 단순 아이콘 PNG 생성 (내장 모듈만 사용). 실행: node scripts/gen-icons.mjs
import { deflateSync } from 'node:zlib'
import { mkdirSync, writeFileSync } from 'node:fs'

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})
const crc = (b) => {
  let c = 0xffffffff
  for (const x of b) c = crcTable[(c ^ x) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}
const chunk = (t, d) => {
  const len = Buffer.alloc(4); len.writeUInt32BE(d.length)
  const td = Buffer.concat([Buffer.from(t), d])
  const c = Buffer.alloc(4); c.writeUInt32BE(crc(td))
  return Buffer.concat([len, td, c])
}
// bg 배경, fg 사각 막대 3개(차트 모양). pad: 안전영역 비율
function png(size, bg, fg, pad) {
  const raw = Buffer.alloc((size * 3 + 1) * size)
  const inner = size * (1 - 2 * pad), x0 = size * pad
  const bars = [0.45, 0.7, 1.0]
  for (let y = 0; y < size; y++) {
    raw[y * (size * 3 + 1)] = 0
    for (let x = 0; x < size; x++) {
      let col = bg
      const u = (x - x0) / inner, v = (y - x0) / inner
      if (u >= 0 && u <= 1 && v >= 0 && v <= 1) {
        const i = Math.floor(u * 3), within = (u * 3) % 1
        if (within > 0.15 && within < 0.85 && v > 1 - bars[i] * 0.9 - 0.05 && v < 0.95) col = fg
      }
      const o = y * (size * 3 + 1) + 1 + x * 3
      raw[o] = col[0]; raw[o + 1] = col[1]; raw[o + 2] = col[2]
    }
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr[8] = 8; ihdr[9] = 2
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))])
}
const bg = [15, 23, 42], fg = [52, 211, 153]
mkdirSync('public/icons', { recursive: true })
writeFileSync('public/icons/icon-192.png', png(192, bg, fg, 0.15))
writeFileSync('public/icons/icon-512.png', png(512, bg, fg, 0.15))
writeFileSync('public/icons/icon-maskable-512.png', png(512, bg, fg, 0.3))
writeFileSync('public/icons/apple-touch-icon.png', png(180, bg, fg, 0.15))
console.log('icons written')
