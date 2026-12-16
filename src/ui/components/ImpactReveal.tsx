import { Money, useMoneyText } from '@/ui/privacy'
import type { PurchaseImpact } from '@/domain/impact'
import '@/ui/impact.css'

interface Props {
  impact: PurchaseImpact
  charges: { month: string; amount: number }[]
  recoveryMonths: 3 | 6 | 12
  onRecoveryMonths: (n: 3 | 6 | 12) => void
  animate: boolean
}

const fmt1 = (n: number) => n.toFixed(1)

export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches === true
}

export default function ImpactReveal({ impact, charges, recoveryMonths, onRecoveryMonths, animate }: Props) {
  const money = useMoneyText()
  const live = { role: 'status', 'aria-live': 'polite' } as const
  const cls = `flex flex-col gap-3 rounded border border-gray-300 p-4 ${animate ? 'impact-fire' : ''}`

  if (impact.status === 'incomplete-settings') {
    return (
      <div className={cls} {...live}>
        <p className="font-bold">설정이 아직 부족합니다.</p>
        <p>설정에서 월급·고정비·데이트 예산을 입력하면 영향을 계산할 수 있습니다.</p>
      </div>
    )
  }

  if (impact.status === 'no-capacity') {
    return (
      <div className={cls} {...live}>
        <p className="text-xl font-bold text-red-700">! 이번 달 저축 불가</p>
        <p>이미 이번 달 저축 가능 금액이 없습니다. 이 지출은 저축을 더 줄이게 됩니다.</p>
        <ul className="text-sm">
          {charges.map((c) => <li key={c.month}>{c.month} 청구 <Money value={c.amount} /></li>)}
        </ul>
      </div>
    )
  }

  const first = impact.perMonth[0]
  const noDrop = impact.impactAmount === 0
  return (
    <div className={cls} {...live}>
      <p className="text-sm text-gray-600">{first.month} 저축 가능 금액</p>
      <p className="sr-only">
        {noDrop
          ? `저축 가능 금액은 ${money(first.before)} 그대로입니다`
          : `저축 가능 금액이 ${money(first.before)}에서 ${money(first.after)}으로 줄어듭니다`}
      </p>
      <p aria-hidden="true" className="impact-number-wrap text-3xl font-extrabold tabular-nums text-red-700 sm:text-4xl">
        <span className="impact-number">{noDrop ? '' : '▼ '}<Money value={first.before} /> → <Money value={first.after} /></span>
      </p>
      {impact.perMonth.length > 1 && (
        <table className="w-full text-sm tabular-nums">
          <thead>
            <tr className="text-left"><th>월</th><th>현재</th><th>변경 후</th></tr>
          </thead>
          <tbody>
            {impact.perMonth.map((p) => (
              <tr key={p.month}>
                <td>{p.month}</td><td><Money value={p.before} /></td><td><Money value={p.after} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {noDrop && <p>이미 잡아 둔 예산 안의 지출이라 저축 가능 금액이 줄지 않습니다.</p>}
      {!noDrop && impact.monthsErased !== null && <p>저축 {fmt1(impact.monthsErased)}개월치 증발</p>}
      {!noDrop && impact.delayMonths !== null && <p>목표 도달 약 {fmt1(impact.delayMonths)}개월 지연</p>}
      {!noDrop && impact.goalShortfall && (
        <p className="tabular-nums">
          목표 미달 예상 금액 <Money value={impact.goalShortfall.before} /> → <Money value={impact.goalShortfall.after} />
        </p>
      )}
      {!noDrop && <p className="flex flex-wrap items-center gap-1">
        지연 없이 복구하려면 이후
        <select aria-label="복구 기간" value={recoveryMonths}
          onChange={(e) => onRecoveryMonths(Number(e.target.value) as 3 | 6 | 12)}
          className="rounded border border-gray-300 px-1 py-1">
          <option value={3}>3</option><option value={6}>6</option><option value={12}>12</option>
        </select>
        개월간 매월 +{money(impact.recoveryPerMonth)} 추가 저축
      </p>}
      <p className="text-sm text-gray-500">투자 수익률은 반영하지 않은 단순 계산입니다.</p>
    </div>
  )
}
