import { computePurchaseImpact } from './impact'
import { projectGoal } from './goal'

const months = ['2027-01', '2027-02', '2027-03']
const charges = months.map((month) => ({ month, amount: 300000 }))
const cap = Object.fromEntries(months.map((m) => [m, 1800000])) as Record<string, number | null>

const base = {
  amount: 900000,
  charges,
  capacityByMonth: cap,
  monthlyPace: 1200000 as number | null,
  recoveryMonths: 6 as 3 | 6 | 12,
}
// I2: delay is only shown for a goal; this one is comfortably on pace.
const onPaceGoal = { currentAssets: 0, targetAmount: 10000000, targetDate: '2031-12-01', today: '2026-12-16' }

describe('computePurchaseImpact', () => {
  it('computes the sample scenario', () => {
    const r = computePurchaseImpact({ ...base, goal: onPaceGoal })
    expect(r.status).toBe('ok')
    expect(r.perMonth).toHaveLength(3)
    expect(r.perMonth[0]).toEqual({ month: '2027-01', before: 1800000, after: 1500000 })
    expect(r.monthsErased).toBeCloseTo(0.5, 2)
    expect(r.delayMonths).toBeCloseTo(0.75, 2)
    expect(r.recoveryPerMonth).toBe(150000)
  })

  it('recovery per month depends on N', () => {
    expect(computePurchaseImpact({ ...base, recoveryMonths: 3 }).recoveryPerMonth).toBe(300000)
    expect(computePurchaseImpact({ ...base, recoveryMonths: 12 }).recoveryPerMonth).toBe(75000)
  })

  it('no-capacity when first capacity is 0 or negative', () => {
    for (const v of [0, -100]) {
      const r = computePurchaseImpact({ ...base, capacityByMonth: { ...cap, '2027-01': v } })
      expect(r.status).toBe('no-capacity')
      expect(r.monthsErased).toBeNull()
    }
  })

  it('incomplete-settings when any capacity is null (takes precedence)', () => {
    const r = computePurchaseImpact({ ...base, capacityByMonth: { ...cap, '2027-01': 0, '2027-03': null } })
    expect(r.status).toBe('incomplete-settings')
    const r2 = computePurchaseImpact({ ...base, capacityByMonth: { ...cap, '2027-02': null } })
    expect(r2.status).toBe('incomplete-settings')
  })

  it('null or non-positive pace gives null delay', () => {
    const r = computePurchaseImpact({ ...base, monthlyPace: null })
    expect(r.delayMonths).toBeNull()
    expect(r.status).toBe('ok')
    expect(r.monthsErased).toBeCloseTo(0.5, 2)
    expect(r.recoveryPerMonth).toBe(150000)
    expect(computePurchaseImpact({ ...base, monthlyPace: 0 }).delayMonths).toBeNull()
  })

  it('throws RangeError for invalid amount', () => {
    for (const a of [0, -1, 1.5]) {
      expect(() => computePurchaseImpact({ ...base, amount: a })).toThrow(RangeError)
    }
  })
})

describe('computePurchaseImpact goal handling (I2)', () => {
  it('no goal -> no delay and no shortfall', () => {
    const r = computePurchaseImpact(base)
    expect(r.delayMonths).toBeNull()
    expect(r.goalShortfall).toBeNull()
    expect(computePurchaseImpact({ ...base, goal: { ...onPaceGoal, targetAmount: null } }).delayMonths).toBeNull()
  })
  it('on-pace goal -> delay months, no shortfall', () => {
    const r = computePurchaseImpact({ ...base, goal: onPaceGoal })
    expect(r.delayMonths).toBeCloseTo(900000 / 1200000, 6)
    expect(r.goalShortfall).toBeNull()
  })
  it('goal already missed at current pace -> shortfall before/after instead of delay', () => {
    const goal = { currentAssets: 0, targetAmount: 60000000, targetDate: '2027-12-16', today: '2026-12-16' }
    const r = computePurchaseImpact({ ...base, goal })
    expect(r.delayMonths).toBeNull()
    expect(r.goalShortfall).not.toBeNull()
    const s = r.goalShortfall!
    expect(Number.isInteger(s.before)).toBe(true)
    expect(s.before).toBeGreaterThan(0)
    expect(s.after).toBe(s.before + 900000)
  })
})

describe('computePurchaseImpact with capacityAfterByMonth (I1)', () => {
  it('uses the given after values; no drop means nothing erased', () => {
    const r = computePurchaseImpact({
      ...base, amount: 100000, charges: [{ month: '2027-01', amount: 100000 }],
      capacityByMonth: { '2027-01': 1650000 }, capacityAfterByMonth: { '2027-01': 1650000 }, goal: onPaceGoal,
    })
    expect(r.perMonth).toEqual([{ month: '2027-01', before: 1650000, after: 1650000 }])
    expect(r.monthsErased).toBe(0)
    expect(r.delayMonths).toBe(0)
    expect(r.impactAmount).toBe(0)
  })
  it('partial drop drives erased/recovery', () => {
    const r = computePurchaseImpact({
      ...base, amount: 400000, charges: [{ month: '2027-01', amount: 400000 }],
      capacityByMonth: { '2027-01': 1000000 }, capacityAfterByMonth: { '2027-01': 750000 },
    })
    expect(r.impactAmount).toBe(250000)
    expect(r.monthsErased).toBeCloseTo(0.25, 6)
    expect(r.recoveryPerMonth).toBe(Math.ceil(250000 / 6))
  })
})

describe('projectGoal', () => {
  const g = {
    currentAssets: 4000000,
    monthlyPace: 1200000,
    targetAmount: 50000000,
    targetDate: '2031-12-16',
    today: '2026-12-16',
  }

  it('projects at target date', () => {
    const months = (Date.UTC(2031, 11, 16) - Date.UTC(2026, 11, 16)) / 86400000 / 30.4375
    expect(months).toBeGreaterThan(59)
    expect(months).toBeLessThan(61)
    const r = projectGoal(g)
    const projected = g.currentAssets + g.monthlyPace * months
    expect(r.projectedAtTargetDate).toBe(Math.round(projected)) // I3: integer KRW
    expect(r.shortfall).toBe(Math.max(0, Math.ceil(g.targetAmount - projected)))
    expect(r.monthsToGoal).toBeCloseTo((g.targetAmount - g.currentAssets) / g.monthlyPace, 6)
  })

  it('shortfall equals target minus projected when behind', () => {
    const r = projectGoal({ ...g, monthlyPace: 600000 })
    expect(r.shortfall).toBeGreaterThan(0)
    expect(Math.abs(r.shortfall - (g.targetAmount - r.projectedAtTargetDate))).toBeLessThanOrEqual(1)
  })

  it('past target date keeps assets', () => {
    const r = projectGoal({ ...g, targetDate: '2026-01-01' })
    expect(r.projectedAtTargetDate).toBe(g.currentAssets)
  })

  it('already achieved has zero shortfall and zero months', () => {
    const r = projectGoal({ ...g, currentAssets: 60000000 })
    expect(r.shortfall).toBe(0)
    expect(r.monthsToGoal).toBe(0)
  })

  it('zero pace gives null monthsToGoal', () => {
    expect(projectGoal({ ...g, monthlyPace: 0 }).monthsToGoal).toBeNull()
  })
})
