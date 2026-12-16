import { describe, expect, it } from 'vitest'
import { pickGoal, projectGoal } from './goal'
import type { Goal } from './types'

const g = (o: Partial<Goal>): Goal => ({
  id: 'g', updatedAt: 1, deleted: false, name: 'x', targetAmount: 100, targetDate: null, startDate: null, ...o,
})

describe('projectGoal integer money (I3)', () => {
  it('fractional remaining months still yield integer shortfall and projection', () => {
    // 2026-12-16 -> 2027-03-01 is a fractional number of months
    const r = projectGoal({ currentAssets: 1000, monthlyPace: 333333, targetAmount: 5000000, targetDate: '2027-03-01', today: '2026-12-16' })
    expect(Number.isInteger(r.shortfall)).toBe(true)
    expect(Number.isInteger(r.projectedAtTargetDate)).toBe(true)
    const months = (Date.UTC(2027, 2, 1) - Date.UTC(2026, 11, 16)) / 86400000 / 30.4375
    const raw = 1000 + 333333 * months
    expect(r.shortfall).toBe(Math.ceil(5000000 - raw))
    expect(r.projectedAtTargetDate).toBe(Math.round(raw))
  })
})

describe('pickGoal (I6)', () => {
  it('prefers the first live goal with a date, else first live goal, else null', () => {
    expect(pickGoal([])).toBeNull()
    expect(pickGoal([g({ id: 'a', deleted: true, targetDate: '2030-01-01' }), g({ id: 'b' })])!.id).toBe('b')
    expect(pickGoal([g({ id: 'a' }), g({ id: 'b', targetDate: '2030-01-01' })])!.id).toBe('b')
    expect(pickGoal([g({ id: 'a', deleted: true })])).toBeNull()
  })
})
