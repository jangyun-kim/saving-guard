export const MAX_AMOUNT = 1e12

export function formatKRW(n: number): string {
  const v = Math.round(n) || 0 // integer KRW only; avoid "-0"
  return `${v.toLocaleString('en-US', { maximumFractionDigits: 0 })}원`
}

export function parseAmount(input: string, opts: { allowZero?: boolean } = {}): number | null {
  const s = input.trim()
  if (!/^\d{1,3}(,\d{3})+$|^\d+$/.test(s)) return null
  const n = Number(s.replace(/,/g, ''))
  const min = opts.allowZero ? 0 : 1
  if (!Number.isSafeInteger(n) || n < min || n > MAX_AMOUNT) return null
  return n
}
