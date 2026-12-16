export type Risk = 'stable' | 'balanced' | 'growth'

export interface AllocationInput {
  monthlySaving: number
  monthsToTarget: number
  risk: Risk
  emergencyHave: number
  monthlyEssential: number
}

export interface Allocation {
  emergency: number
  cash: number
  savings: number
  etf: number
  stocks: number
  notes: string[]
}

// Integer percents avoid float error (values stay far below 2^53 for realistic KRW).
const RISK_CAP_PCT: Record<Risk, number> = { stable: 40, balanced: 60, growth: 80 }

function nn(n: number): number {
  return Number.isFinite(n) && n > 0 ? n : 0
}

/** Generic principles-based split of a monthly saving amount. Not investment advice. */
export function suggestAllocation(a: AllocationInput): Allocation {
  if (!Number.isFinite(a.monthlySaving) || a.monthlySaving <= 0) {
    return { emergency: 0, cash: 0, savings: 0, etf: 0, stocks: 0, notes: ['월 저축액이 없어 배분할 금액이 없어요.'] }
  }
  const saving = Math.floor(a.monthlySaving)
  const months = nn(a.monthsToTarget)
  const notes: string[] = []

  const gap = Math.max(0, nn(a.monthlyEssential) * 3 - nn(a.emergencyHave))
  const emergency = Math.min(Math.ceil(gap), Math.floor((saving * 30) / 100))
  if (gap > 0) notes.push('비상금이 부족해 우선 채웁니다')
  const rest = saving - emergency

  const horizonPct = months >= 60 ? 100 : months >= 24 ? 70 : 30
  const risky = Math.floor((rest * RISK_CAP_PCT[a.risk] * horizonPct) / 10000)
  const safe = rest - risky
  const stocks = Math.floor((risky * 20) / 100)
  const etf = risky - stocks
  const cash = Math.floor((safe * (months < 24 ? 50 : 30)) / 100)
  const savings = safe - cash

  if (months < 24) {
    notes.push('목표일이 가까워 위험자산 비중을 낮췄습니다')
    if (a.risk !== 'stable') notes.push('목표일이 가까우면 투자한 돈이 곧 필요할 수 있어 손실 위험에 유의하세요')
  }
  return { emergency, cash, savings, etf, stocks, notes }
}
