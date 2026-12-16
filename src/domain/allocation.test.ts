import { describe, expect, it } from 'vitest'
import { suggestAllocation } from '@/domain/allocation'

type Risk = 'stable' | 'balanced' | 'growth'
const sum = (r: ReturnType<typeof suggestAllocation>) => r.emergency + r.cash + r.savings + r.etf + r.stocks
const base = { monthlySaving: 1200000, monthsToTarget: 60, risk: 'balanced' as Risk, emergencyHave: 10_000_000, monthlyEssential: 900000 }

describe('suggestAllocation', () => {
  it('always sums to monthlySaving with integers', () => {
    for (const risk of ['stable', 'balanced', 'growth'] as Risk[])
      for (const monthsToTarget of [0, 12, 24, 59, 60, 120])
        for (const monthlySaving of [0, 1, 7, 1200000])
          for (const emergencyHave of [0, 100_000_000])
            for (const monthlyEssential of [0, 900000]) {
              const r = suggestAllocation({ monthlySaving, monthsToTarget, risk, emergencyHave, monthlyEssential })
              expect(sum(r)).toBe(monthlySaving)
              for (const v of [r.emergency, r.cash, r.savings, r.etf, r.stocks]) {
                expect(Number.isInteger(v)).toBe(true)
                expect(v).toBeGreaterThanOrEqual(0)
              }
            }
  })
  it('12 months gives less risky amount than 60', () => {
    const a = suggestAllocation({ ...base, monthsToTarget: 12 })
    const b = suggestAllocation({ ...base, monthsToTarget: 60 })
    expect(a.etf + a.stocks).toBeLessThan(b.etf + b.stocks)
  })
  it('no emergency when fund meets target', () => {
    expect(suggestAllocation({ ...base, emergencyHave: 900000 * 3 }).emergency).toBe(0)
  })
  it('caps emergency at 30% of saving', () => {
    const r = suggestAllocation({ ...base, emergencyHave: 0 })
    expect(r.emergency).toBe(360000)
    expect(r.notes.join(' ')).toContain('비상금이 부족해 우선 채웁니다')
  })
  it('emergency limited by gap', () => {
    const r = suggestAllocation({ ...base, emergencyHave: 900000 * 3 - 1000 })
    expect(r.emergency).toBe(1000)
  })
  it('applies exact rule values', () => {
    const r = suggestAllocation({ ...base, risk: 'growth', emergencyHave: 10_000_000 })
    // rest 1,200,000; risky 80% = 960,000; stocks 192,000; etf 768,000; safe 240,000; cash 72,000
    expect(r).toMatchObject({ emergency: 0, stocks: 192000, etf: 768000, cash: 72000, savings: 168000 })
  })
  it('zeros for zero, negative, NaN saving', () => {
    for (const monthlySaving of [0, -5, NaN, Infinity]) {
      const r = suggestAllocation({ ...base, monthlySaving })
      expect(sum(r)).toBe(0)
      expect(r.notes.length).toBeGreaterThan(0)
    }
  })
  it('negative other inputs treated as 0', () => {
    const r = suggestAllocation({ ...base, monthsToTarget: -3, emergencyHave: -1, monthlyEssential: -1 })
    expect(sum(r)).toBe(1200000)
    expect(r.emergency).toBe(0)
    expect(r.notes.join(' ')).toContain('목표일이 가까워')
  })
  it('notes for near target with risk', () => {
    const n = suggestAllocation({ ...base, monthsToTarget: 10 }).notes.join(' ')
    expect(n).toContain('목표일이 가까워 위험자산 비중을 낮췄습니다')
    expect(n).toContain('곧 필요할 수 있')
    expect(suggestAllocation({ ...base, monthsToTarget: 10, risk: 'stable' }).notes.join(' ')).not.toContain('곧 필요할 수 있')
  })
  it('matches exact integer rule for known float-error cases', () => {
    const run = (risk: Risk, rest: number) =>
      suggestAllocation({ ...base, risk, monthsToTarget: 30, monthlySaving: rest })
    const r = (risk: Risk, rest: number) => { const x = run(risk, rest); return x.etf + x.stocks }
    expect(r('balanced', 150)).toBe(63)
    expect(r('stable', 225)).toBe(63)
    expect(r('growth', 225)).toBe(126)
    expect(r('stable', 425)).toBe(119)
  })
  it('matches independent integer computation over rest 1..5000', () => {
    const caps: Record<Risk, number> = { stable: 40, balanced: 60, growth: 80 }
    for (const risk of ['stable', 'balanced', 'growth'] as Risk[])
      for (const [months, hp, cp] of [[60, 100, 30], [30, 70, 30], [12, 30, 50]] as const)
        for (let rest = 1; rest <= 5000; rest++) {
          const risky = Math.floor((rest * caps[risk] * hp) / 10000)
          const stocks = Math.floor((risky * 20) / 100)
          const safe = rest - risky
          const cash = Math.floor((safe * cp) / 100)
          const x = suggestAllocation({ ...base, risk, monthsToTarget: months, monthlySaving: rest })
          expect([x.emergency, x.stocks, x.etf, x.cash, x.savings]).toEqual([0, stocks, risky - stocks, cash, safe - cash])
        }
  })
})
