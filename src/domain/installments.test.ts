import { splitInstallment, billingMonth, installmentCharges } from './installments'

describe('splitInstallment', () => {
  it('puts remainder on early months', () => {
    const r = splitInstallment(1000000, 3)
    expect(r).toEqual([333334, 333333, 333333])
    expect(r.reduce((a, b) => a + b, 0)).toBe(1000000)
  })
  it('splits evenly', () => expect(splitInstallment(900000, 3)).toEqual([300000, 300000, 300000]))
  it('small remainder', () => expect(splitInstallment(100, 3)).toEqual([34, 33, 33]))
  it('single month', () => expect(splitInstallment(500, 1)).toEqual([500]))
})

describe('billingMonth', () => {
  const card = { closingDay: 15, paymentDay: 25 }
  it('before closing', () => expect(billingMonth('2026-12-10', card)).toBe('2026-12'))
  it('closing day inclusive', () => expect(billingMonth('2026-12-15', card)).toBe('2026-12'))
  it('year boundary', () => expect(billingMonth('2026-12-16', card)).toBe('2027-01'))
  it('payment before closing -> next month', () =>
    expect(billingMonth('2026-12-10', { closingDay: 15, paymentDay: 5 })).toBe('2027-01'))
  it('closingDay 31 in short month', () =>
    expect(billingMonth('2027-02-28', { closingDay: 31, paymentDay: 25 })).toBe('2027-03'))
})

describe('installmentCharges', () => {
  it('no card: starts at use month', () => {
    expect(installmentCharges({ total: 900000, months: 3, useDate: '2026-12-16' })).toEqual([
      { month: '2026-12', amount: 300000 },
      { month: '2027-01', amount: 300000 },
      { month: '2027-02', amount: 300000 },
    ])
  })
})

describe('splitInstallment guard (Z7)', () => {
  it.each([[100, 0], [100, -1], [2, 3], [100, 1.5], [10.5, 2]])('throws RangeError for total=%d months=%d', (t, m) => {
    expect(() => splitInstallment(t, m)).toThrow(RangeError)
  })
})
