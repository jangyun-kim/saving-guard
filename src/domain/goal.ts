import type { Goal } from './types'

const DAYS_PER_MONTH = 30.4375

function utcDay(date: string): number {
  const [y, m, d] = date.split('-').map(Number)
  return Date.UTC(y, m - 1, d)
}

/** Months (fractional) from today to target; 0 if target is not after today. */
export function remainingMonths(today: string, targetDate: string): number {
  const days = (utcDay(targetDate) - utcDay(today)) / 86400000
  return days > 0 ? days / DAYS_PER_MONTH : 0
}

/** Money outputs are integer KRW (projection rounded, shortfall rounded up). */
export function projectGoal(a: {
  currentAssets: number
  monthlyPace: number
  targetAmount: number
  targetDate: string
  today: string
}): { monthsToGoal: number | null; projectedAtTargetDate: number; shortfall: number } {
  const months = remainingMonths(a.today, a.targetDate)
  const raw = a.currentAssets + a.monthlyPace * months
  const projectedAtTargetDate = Math.round(raw)
  const shortfall = Math.max(0, Math.ceil(a.targetAmount - raw))
  const monthsToGoal =
    a.monthlyPace > 0 ? Math.max(0, (a.targetAmount - a.currentAssets) / a.monthlyPace) : null
  return { monthsToGoal, projectedAtTargetDate, shortfall }
}

/** The one goal the app works with: first live goal with a target date, else first live goal. */
export function pickGoal(goals: Goal[]): Goal | null {
  const live = goals.filter((g) => !g.deleted)
  return live.find((g) => g.targetDate) ?? live[0] ?? null
}
