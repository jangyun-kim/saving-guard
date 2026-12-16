interface CardRule {
  closingDay: number
  paymentDay: number
}

export function splitInstallment(total: number, months: number): number[] {
  if (!Number.isInteger(months) || months < 1 || !Number.isInteger(total) || total < months) {
    throw new RangeError('installment needs integer months >= 1 and integer total >= months')
  }
  const base = Math.floor(total / months)
  const rem = total - base * months
  return Array.from({ length: months }, (_, i) => base + (i < rem ? 1 : 0))
}

function parseMonth(ym: string): [number, number] {
  const [y, m] = ym.split('-')
  return [Number(y), Number(m)]
}

function fmt(y: number, m: number): string {
  return `${y}-${String(m).padStart(2, '0')}`
}

function addMonths(ym: string, n: number): string {
  const [y, m] = parseMonth(ym)
  const idx = y * 12 + (m - 1) + n
  return fmt(Math.floor(idx / 12), (idx % 12) + 1)
}

export function billingMonth(useDate: string, card: CardRule): string {
  const [y, m, d] = useDate.split('-').map(Number)
  const useMonth = fmt(y, m)
  const closing = d <= card.closingDay ? useMonth : addMonths(useMonth, 1)
  return card.paymentDay > card.closingDay ? closing : addMonths(closing, 1)
}

export function installmentCharges(a: {
  total: number
  months: number
  useDate: string
  card?: CardRule
}): { month: string; amount: number }[] {
  const first = a.card ? billingMonth(a.useDate, a.card) : a.useDate.slice(0, 7)
  return splitInstallment(a.total, a.months).map((amount, i) => ({
    month: addMonths(first, i),
    amount,
  }))
}
