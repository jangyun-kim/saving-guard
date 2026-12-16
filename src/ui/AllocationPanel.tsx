import { useEffect, useState } from 'react'
import { repo } from '@/db/repo'
import { suggestAllocation, type Risk } from '@/domain/allocation'
import { pickGoal, remainingMonths } from '@/domain/goal'
import { Money } from '@/ui/privacy'
import type { Account, Category, Goal, Holding, Installment, Settings, Transaction } from '@/domain/types'
import AmountInput from '@/ui/components/AmountInput'
import { computeMonthData, localToday } from '@/ui/useMonthData'

interface Data { settings: Settings; goal: Goal | null; holdingsTotal: number; capacity: number | null }

export default function AllocationPanel() {
  const [d, setD] = useState<Data | null>(null)
  const [risk, setRisk] = useState<Risk>('stable')
  const [have, setHave] = useState<number | null>(null)

  useEffect(() => {
    void (async () => {
      const [settings, goals, holdings, accounts, categories, transactions, installments] = await Promise.all([
        repo.getSettings(), repo.list<Goal>('goals'), repo.list<Holding>('holdings'),
        repo.list<Account>('accounts'), repo.list<Category>('categories'),
        repo.list<Transaction>('transactions'), repo.list<Installment>('installments'),
      ])
      const goal = pickGoal(goals)
      const today = localToday()
      // spec §5.4: the input is this month's 월 저축 가능액 (same computation as Home)
      const { capacity } = computeMonthData({
        settings, accounts, categories, transactions, installments, goal, holdings, month: today.slice(0, 7), today,
      })
      setD({
        settings, goal, capacity,
        holdingsTotal: holdings.reduce((s, h) => s + (h.valuation || 0), 0),
      })
    })()
  }, [])

  return (
    <section aria-label="저축 예산 배분" className="space-y-3">
      <h3 className="font-semibold">저축 예산 배분 제안</h3>
      {d && <Body d={d} risk={risk} setRisk={setRisk} have={have} setHave={setHave} />}
      <p className="text-sm text-gray-500">일반 원칙에 따른 참고용이며 투자 자문이 아닙니다</p>
    </section>
  )
}

/** Largest-remainder rounding so the shown percents sum to 100. */
function percentages(vals: number[]): number[] {
  const total = vals.reduce((a, b) => a + b, 0)
  if (total <= 0) return vals.map(() => 0)
  const raw = vals.map((v) => (v * 100) / total)
  const out = raw.map(Math.floor)
  let left = 100 - out.reduce((a, b) => a + b, 0)
  const order = raw.map((x, i) => ({ i, f: x - Math.floor(x) })).sort((a, b) => b.f - a.f || a.i - b.i)
  for (const { i } of order) { if (left-- <= 0) break; out[i]++ }
  return out
}

const ROWS = ['비상금', '현금성(CMA·파킹)', '예적금', 'ETF', '개별주'] as const

function Body({ d, risk, setRisk, have, setHave }: {
  d: Data; risk: Risk; setRisk: (r: Risk) => void; have: number | null; setHave: (n: number | null) => void
}) {
  const { settings, goal } = d
  const saving = settings.monthlySavingsTarget
  const fixed = settings.fixedCosts
  const targetDate = goal?.targetDate ?? null
  const missing: string[] = []
  if (saving === null || saving === undefined || !(saving > 0)) missing.push('월 저축 목표')
  if (fixed === null || fixed === undefined) missing.push('월 고정비')
  if (d.capacity === null) missing.push('월급·데이트 예산')
  if (!targetDate) missing.push('목표 날짜')
  if (missing.length > 0) {
    return <p className="text-gray-500">설정에서 {missing.join(', ')}을(를) 입력하면 배분을 제안해 드려요.</p>
  }
  const months = Math.max(0, Math.floor(remainingMonths(localToday(), targetDate!)))
  const essential = (fixed ?? 0) + (settings.otherBudget ?? 0)
  const capacity = d.capacity!
  const base = Math.max(0, Math.min(capacity, saving!))
  const r = suggestAllocation({
    monthlySaving: base, monthsToTarget: months, risk, emergencyHave: have ?? 0, monthlyEssential: essential,
  })
  const vals = [r.emergency, r.cash, r.savings, r.etf, r.stocks]
  const pcts = percentages(vals)
  return (
    <>
      <div className="flex flex-wrap gap-4">
        <div className="flex flex-col gap-1">
          <label htmlFor="alloc-risk" className="text-base font-medium">위험 성향</label>
          <select id="alloc-risk" value={risk} onChange={(e) => setRisk(e.target.value as Risk)}
            className="rounded border border-gray-300 px-3 py-2 text-base">
            <option value="stable">안정</option>
            <option value="balanced">보통</option>
            <option value="growth">공격</option>
          </select>
        </div>
        <AmountInput label="비상금 보유액" value={have} onChange={setHave} allowZero />
      </div>
      {capacity < saving! && (
        <p role="note" className="rounded bg-amber-50 p-2 text-sm text-amber-800">
          이번 달 저축 가능액(<Money value={capacity} />)이 월 목표 저축액(<Money value={saving!} />)보다 적어
          저축 가능액 기준으로 배분합니다.
        </p>
      )}
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left text-gray-500"><th>항목</th><th className="text-right">월 금액</th><th className="text-right">비중</th></tr>
        </thead>
        <tbody>
          {ROWS.map((name, i) => (
            <tr key={name}>
              <td>{name}</td>
              <td className="text-right"><Money value={vals[i]} /></td>
              <td className="text-right">{pcts[i]}%</td>
            </tr>
          ))}
        </tbody>
      </table>
      {r.notes.length > 0 && <ul className="list-disc pl-5 text-sm text-gray-700">{r.notes.map((n) => <li key={n}>{n}</li>)}</ul>}
      {d.holdingsTotal > 0 && <p className="text-sm text-gray-500">현재 보유 자산 평가액: <Money value={d.holdingsTotal} /></p>}
    </>
  )
}
