import { formatKRW, parseAmount } from './money'

describe('money', () => {
  it('formatKRW', () => {
    expect(formatKRW(1500000)).toBe('1,500,000원')
  })
  it('parseAmount accepts positive integers with commas', () => {
    expect(parseAmount('1,200,000')).toBe(1200000)
  })
  it.each(['0', '-5', '12.5', '', 'abc', '99999999999999'])('parseAmount rejects %j', (s) => {
    expect(parseAmount(s)).toBeNull()
  })
})

describe('money hardening (I3, Z1)', () => {
  it('formatKRW rounds fractional values and never shows decimals', () => {
    expect(formatKRW(699109.828)).toBe('699,110원')
    expect(formatKRW(1.4)).toBe('1원')
    expect(formatKRW(-0.2)).toBe('0원')
    expect(formatKRW(-1500)).toBe('-1,500원')
    expect(formatKRW(0)).toBe('0원')
  })
  it('parseAmount allowZero accepts 0 but still rejects negatives/decimals', () => {
    expect(parseAmount('0', { allowZero: true })).toBe(0)
    expect(parseAmount('0')).toBeNull()
    expect(parseAmount('-1', { allowZero: true })).toBeNull()
    expect(parseAmount('1.5', { allowZero: true })).toBeNull()
    expect(parseAmount('1,000', { allowZero: true })).toBe(1000)
  })
})
