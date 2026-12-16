import { Money } from '@/ui/privacy'
import StatCard from '@/ui/components/StatCard'
import { useMonthData } from '@/ui/useMonthData'

interface Props {
  onOpenSettings?: () => void
  onOpenCalculator?: () => void
}

const pad = (n: number) => String(n).padStart(2, '0')
function currentMonth() {
  const d = new Date()
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`
}

export default function HomePage({ onOpenSettings, onOpenCalculator }: Props) {
  const d = useMonthData(currentMonth())
  const s = d.settings

  if (d.loading) return <p className="text-gray-500">불러오는 중…</p>
  if (d.error) {
    return (
      <section className="space-y-3">
        <h2 className="text-xl font-bold">홈</h2>
        <p role="alert" className="text-red-600">{d.error}</p>
        <button type="button" onClick={() => void d.reload()} className="rounded border border-gray-300 px-4 py-2">
          다시 시도
        </button>
      </section>
    )
  }
  const banner = d.sampleActive && (
    <p role="note" className="rounded bg-amber-50 p-2 text-sm text-amber-800">샘플 데이터 사용 중</p>
  )

  if (!s || s.monthlyIncome === null || s.fixedCosts === null || s.dateBudget === null || d.capacity === null) {
    return (
      <section className="space-y-3">
        <h2 className="text-xl font-bold">홈</h2>
        {banner}
        <p>설정에서 월급·고정비·데이트 예산을 입력하세요</p>
        <button type="button" onClick={onOpenSettings} className="rounded bg-blue-600 px-4 py-2 text-white">
          설정으로 이동
        </button>
      </section>
    )
  }

  const capacity = d.capacity
  const target = s.monthlySavingsTarget
  let icon = ''
  let tone = 'text-gray-900'
  let label = ''
  if (capacity <= 0) {
    icon = '!'; tone = 'text-red-700'; label = '저축 불가'
  } else if (target !== null) {
    if (capacity >= target) { icon = '▲'; tone = 'text-green-700'; label = '목표 이상' }
    else { icon = '▼'; tone = 'text-amber-700'; label = '목표 미달' }
  }
  const pct = target ? Math.max(0, Math.min(100, Math.round((capacity / target) * 100))) : 0
  const gp = d.goalProgress

  return (
    <section className="space-y-4">
      <h2 className="text-xl font-bold">홈</h2>
      {banner}
      <div className="grid gap-4 md:grid-cols-2">
        <StatCard title="이번 달 저축 가능액">
          <p className={`flex items-center gap-2 text-2xl font-bold tabular-nums ${tone}`}>
            {icon && <span aria-hidden="true">{icon}</span>}
            <span><Money value={capacity} /></span>
          </p>
          {label && <p className={`text-sm ${tone}`}>{label}</p>}
        </StatCard>

        {target !== null && (
          <StatCard title="월 목표 저축액 대비 진행">
            <div className="h-2 w-full rounded bg-gray-200" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
              <div className="h-2 rounded bg-blue-600" style={{ width: `${pct}%` }} />
            </div>
            <p className="mt-1 text-sm tabular-nums">
              {pct}% (<Money value={Math.max(0, capacity)} /> / <Money value={target} />)
            </p>
          </StatCard>
        )}

        <StatCard title="다가오는 할부 청구">
          {d.upcomingInstallments.length === 0 ? (
            <p className="text-sm text-gray-500">예정된 할부 청구가 없습니다</p>
          ) : (
            <ul className="space-y-1">
              {d.upcomingInstallments.map((u) => (
                <li key={u.month} className="flex justify-between tabular-nums">
                  <span>{u.month}</span>
                  <span><Money value={u.amount} /></span>
                </li>
              ))}
            </ul>
          )}
        </StatCard>

        <StatCard title="목표 진행">
          {d.goal === null || gp.target === null ? (
            <p className="text-sm text-gray-500">설정에서 목표 금액과 목표일을 입력하면 진행 상황을 볼 수 있어요</p>
          ) : (
            <div className="space-y-1 tabular-nums">
              <p>보유 자산 <Money value={gp.assets} /> / 목표 금액 <Money value={gp.target} /></p>
              {gp.achieved ? (
                <p className="text-green-700">목표를 달성했습니다</p>
              ) : gp.targetDatePassed ? (
                <p className="text-amber-700">목표일이 지났습니다</p>
              ) : gp.shortfall === null ? (
                <p className="text-sm text-gray-500">월 목표 저축액과 목표일을 입력하면 예상을 볼 수 있어요</p>
              ) : gp.shortfall > 0 ? (
                <p>부족 예상 금액 <Money value={gp.shortfall} /></p>
              ) : (
                <p className="text-green-700">목표 달성 예상</p>
              )}
            </div>
          )}
        </StatCard>
      </div>
      {onOpenCalculator && (
        <button type="button" onClick={onOpenCalculator} className="rounded bg-blue-600 px-4 py-2 text-white">
          큰 지출 계산
        </button>
      )}
    </section>
  )
}
