import { projectGoal } from './goal'

export interface PurchaseImpact {
  status: 'ok' | 'no-capacity' | 'incomplete-settings'
  perMonth: { month: string; before: number; after: number }[]
  monthsErased: number | null
  /** Months the goal is pushed back; only for a goal that is on pace (spec §9). */
  delayMonths: number | null
  /** For a goal the current pace already misses: expected shortfall before -> after. */
  goalShortfall: { before: number; after: number } | null
  recoveryPerMonth: number
  /** How much savings capacity the purchase actually removes (sum of per-month drops). */
  impactAmount: number
}

export interface ImpactGoal {
  currentAssets: number
  targetAmount: number | null
  targetDate: string | null
  today: string
}

export function computePurchaseImpact(i: {
  amount: number
  charges: { month: string; amount: number }[]
  capacityByMonth: Record<string, number | null>
  /** Capacity per month WITH the purchase applied (same path as Home). Defaults to before - charge. */
  capacityAfterByMonth?: Record<string, number | null>
  monthlyPace: number | null
  recoveryMonths: 3 | 6 | 12
  goal?: ImpactGoal | null
}): PurchaseImpact {
  if (!Number.isInteger(i.amount) || i.amount <= 0) {
    throw new RangeError('amount must be a positive integer')
  }

  const incomplete = i.charges.some(
    (c) =>
      (i.capacityByMonth[c.month] ?? null) === null ||
      (i.capacityAfterByMonth !== undefined && (i.capacityAfterByMonth[c.month] ?? null) === null),
  )

  const perMonth = incomplete
    ? []
    : i.charges.map((c) => {
        const before = i.capacityByMonth[c.month] as number
        const after = i.capacityAfterByMonth ? (i.capacityAfterByMonth[c.month] as number) : before - c.amount
        return { month: c.month, before, after }
      })
  const impactAmount = incomplete
    ? i.amount
    : perMonth.reduce((s, p) => s + Math.max(0, p.before - p.after), 0)

  const recoveryPerMonth = Math.ceil(impactAmount / i.recoveryMonths)
  const pace = i.monthlyPace !== null && i.monthlyPace > 0 ? i.monthlyPace : null

  let delayMonths: number | null = null
  let goalShortfall: PurchaseImpact['goalShortfall'] = null
  const g = i.goal
  if (g && g.targetAmount !== null) {
    const shortfall = g.targetDate
      ? projectGoal({
          currentAssets: g.currentAssets, monthlyPace: pace ?? 0, targetAmount: g.targetAmount,
          targetDate: g.targetDate, today: g.today,
        }).shortfall
      : 0
    if (shortfall > 0) goalShortfall = { before: shortfall, after: shortfall + impactAmount }
    else if (pace !== null) delayMonths = impactAmount / pace
  }

  const common = { delayMonths, goalShortfall, recoveryPerMonth, impactAmount }
  if (incomplete) return { status: 'incomplete-settings', perMonth: [], monthsErased: null, ...common }

  const first = perMonth[0]?.before
  if (first === undefined || first <= 0) {
    return { status: 'no-capacity', perMonth, monthsErased: null, ...common }
  }
  return { status: 'ok', perMonth, monthsErased: impactAmount / first, ...common }
}
