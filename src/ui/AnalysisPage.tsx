import { useCallback, useEffect, useRef, useState } from 'react'
import { repo } from '@/db/repo'
import {
  categoryAverages, cutSuggestions, detectRecurring, installmentOutstanding, lastNMonths,
  type CategoryAvg, type CutSuggestion, type Recurring,
} from '@/domain/analysis'
import { Money } from '@/ui/privacy'
import type { Category, Installment, Transaction } from '@/domain/types'
import AllocationPanel from '@/ui/AllocationPanel'
import { LOAD_ERROR, localToday } from '@/ui/useMonthData'

interface Result {
  avgs: CategoryAvg[]
  suggestions: CutSuggestion[]
  recurring: Recurring[]
  outstanding: number
  dataMonths: number
  hasTx: boolean
}

async function load(): Promise<Result> {
  const [txs, categories, installments] = await Promise.all([
    repo.list<Transaction>('transactions'),
    repo.list<Category>('categories'),
    repo.list<Installment>('installments'),
  ])
  const current = localToday().slice(0, 7)
  const months = lastNMonths(current, 3)
  const avgs = categoryAverages(txs, categories, months)
  const recurring = detectRecurring(txs, months)
  const used = new Set(
    txs.filter((t) => !t.deleted && t.type === 'expense').map((t) => t.date.slice(0, 7)).filter((m) => months.includes(m)),
  )
  return {
    avgs, recurring,
    suggestions: cutSuggestions(avgs, recurring, categories),
    outstanding: installmentOutstanding(installments, current),
    dataMonths: used.size,
    hasTx: avgs.length > 0,
  }
}

export default function AnalysisPage() {
  const [r, setR] = useState<Result | null>(null)
  const [error, setError] = useState<string | null>(null)
  const alive = useRef(true)
  const run = useCallback(async () => {
    setError(null)
    try {
      const res = await load()
      if (alive.current) setR(res)
    } catch {
      if (alive.current) setError(LOAD_ERROR)
    }
  }, [])
  useEffect(() => {
    alive.current = true
    void run()
    return () => { alive.current = false }
  }, [run])

  return (
    <div className="space-y-6">
      <h2 className="text-xl font-bold">분석</h2>
      {error && (
        <div className="space-y-2">
          <p role="alert" className="text-red-600">{error}</p>
          <button type="button" onClick={() => void run()} className="rounded border border-gray-300 px-4 py-2">다시 시도</button>
        </div>
      )}
      {r === null ? null : (
        <>
          <SpendingSection r={r} />
          <AllocationPanel />
        </>
      )}
    </div>
  )
}

function SpendingSection({ r }: { r: Result }) {
  if (!r.hasTx && r.outstanding === 0) {
    return <p className="text-gray-500">아직 분석할 거래가 없어요. 거래를 입력하면 소비 습관을 분석해 드려요.</p>
  }
  return (
    <>
      {r.dataMonths < 3 && (
        <p className="rounded bg-yellow-50 p-2 text-sm text-yellow-800">거래가 3개월 이상 쌓이면 정확해집니다</p>
      )}
      <section aria-label="카테고리별 월 평균">
        <h3 className="mb-2 font-semibold">카테고리별 월 평균</h3>
        {r.avgs.length === 0 ? <p className="text-gray-500">지출 거래가 없어요.</p> : (
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-gray-500">
                <th>카테고리</th><th className="text-right">월 평균</th><th className="text-right">최근 달</th><th className="text-right">변화</th>
              </tr>
            </thead>
            <tbody>
              {r.avgs.map((a) => (
                <tr key={a.categoryId || 'none'}>
                  <td>{a.name}</td>
                  <td className="text-right"><Money value={a.avg} /></td>
                  <td className="text-right"><Money value={a.last} /></td>
                  <td className="text-right">
                    {a.change > 0 ? <>▲ 평균보다 <Money value={a.change} /> 많아요</>
                      : a.change < 0 ? <>▼ 평균보다 <Money value={-a.change} /> 적어요</> : '평균과 같아요'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
      <section aria-label="줄일 곳 제안">
        <h3 className="mb-2 font-semibold">줄일 곳 제안</h3>
        {r.suggestions.length === 0 ? <p className="text-gray-500">지금은 줄일 곳이 보이지 않아요.</p> : (
          <ul className="space-y-1">
            {r.suggestions.map((s) => (
              <li key={`${s.reason}-${s.label}-${s.monthlySaving}`}>
                <span className="font-medium">{s.label}</span> 매달 <Money value={s.monthlySaving} /> 줄일 수 있어요
                <span className="block text-sm text-gray-500">
                  {s.reason === 'increase' ? '최근 달이 평균보다 20% 이상 늘었어요' : '매달 같은 금액이 나가요'}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section aria-label="반복 결제">
        <h3 className="mb-2 font-semibold">반복 결제</h3>
        {r.recurring.length === 0 ? <p className="text-gray-500">반복 결제가 없어요.</p> : (
          <ul className="space-y-1">
            {r.recurring.map((x) => (
              <li key={`${x.memo}-${x.amount}`}>{x.memo} · <Money value={x.amount} /> · {x.months}개월</li>
            ))}
          </ul>
        )}
      </section>
      <section aria-label="남은 할부">
        <h3 className="mb-2 font-semibold">남은 할부 합계</h3>
        <p><Money value={r.outstanding} /></p>
      </section>
    </>
  )
}
