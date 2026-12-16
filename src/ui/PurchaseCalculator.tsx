import { useEffect, useId, useRef, useState } from 'react'
import { repo } from '@/db/repo'
import { pickGoal } from '@/domain/goal'
import { computePurchaseImpact, type ImpactGoal, type PurchaseImpact } from '@/domain/impact'
import type { Account, Category, Goal, Holding, Installment, Settings, Transaction } from '@/domain/types'
import AmountInput from '@/ui/components/AmountInput'
import ImpactReveal, { prefersReducedMotion } from '@/ui/components/ImpactReveal'
import { DATE_ERROR, buildEntry, isValidDate, cardConfigError, isCardExpense, saveEntry, todayStr, validateEntry, type EntryInput } from '@/ui/entry'
import { computeMonthData, localToday } from '@/ui/useMonthData'

interface Props {
  onClose: () => void
  onCommitted: () => void
}

interface Loaded {
  settings: Settings
  accounts: Account[]
  categories: Category[]
  transactions: Transaction[]
  installments: Installment[]
  goals: Goal[]
  holdings: Holding[]
}

interface Result {
  charges: { month: string; amount: number }[]
  capacityByMonth: Record<string, number | null>
  capacityAfterByMonth: Record<string, number | null>
  amount: number
  monthlyPace: number | null
  goal: ImpactGoal | null
  animate: boolean
}

const field = 'rounded border border-gray-300 px-3 py-2 text-base'

export default function PurchaseCalculator({ onClose, onCommitted }: Props) {
  const id = useId()
  const [data, setData] = useState<Loaded | null>(null)
  const [f, setF] = useState<EntryInput>({
    date: todayStr(), type: 'expense', amount: null, accountId: '', toAccountId: '',
    categoryId: '', memo: '', months: 1,
  })
  const [result, setResult] = useState<Result | null>(null)
  const [recovery, setRecovery] = useState<3 | 6 | 12>(6)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const savingRef = useRef(false)

  useEffect(() => {
    void (async () => {
      const [settings, accounts, categories, transactions, installments, goals, holdings] = await Promise.all([
        repo.getSettings(),
        repo.list<Account>('accounts'),
        repo.list<Category>('categories'),
        repo.list<Transaction>('transactions'),
        repo.list<Installment>('installments'),
        repo.list<Goal>('goals'),
        repo.list<Holding>('holdings'),
      ])
      setData({ settings, accounts, categories, transactions, installments, goals, holdings })
      setRecovery([3, 6, 12].includes(settings.recoveryMonths) ? settings.recoveryMonths : 6)
    })()
  }, [])

  const set = (p: Partial<EntryInput>) => {
    setF((cur) => ({ ...cur, ...p }))
    setResult(null)
    setSaveError(null)
  }

  const accounts = data?.accounts ?? []
  const cats = (data?.categories ?? []).filter((c) => c.kind === 'variable')
  const cardExpense = isCardExpense(f, accounts)
  const error = validateEntry(f, accounts)
  const cfgError = cardConfigError(f, accounts)

  function calculate() {
    if (!data || error || f.amount === null) return
    // Build the exact records saveEntry would write, then run Home's computation with and without them.
    const { tx, installment } = buildEntry(f, accounts)
    const charges = installment && installment.months > 1
      ? installment.charges // installments: by billing month
      : [{ month: f.date.slice(0, 7), amount: f.amount }] // everything else hits the use month (I7)
    const today = localToday()
    const goal = pickGoal(data.goals)
    const monthCapacity = (month: string, withPurchase: boolean) => computeMonthData({
      settings: data.settings, accounts: data.accounts, categories: data.categories,
      transactions: withPurchase ? [...data.transactions, tx] : data.transactions,
      installments: withPurchase && installment ? [...data.installments, installment] : data.installments,
      goal, holdings: data.holdings, month, today,
    }).capacity
    const capacityByMonth: Record<string, number | null> = {}
    const capacityAfterByMonth: Record<string, number | null> = {}
    for (const c of charges) {
      capacityByMonth[c.month] = monthCapacity(c.month, false)
      capacityAfterByMonth[c.month] = monthCapacity(c.month, true)
    }
    const assets = data.holdings.filter((h) => !h.deleted).reduce((sum, h) => sum + h.valuation, 0)
    setSaveError(null)
    setResult({
      charges, capacityByMonth, capacityAfterByMonth, amount: f.amount,
      monthlyPace: data.settings.monthlySavingsTarget,
      goal: goal ? { currentAssets: assets, targetAmount: goal.targetAmount, targetDate: goal.targetDate, today } : null,
      animate: !prefersReducedMotion(),
    })
  }

  const impact: PurchaseImpact | null = result
    ? computePurchaseImpact({
        amount: result.amount, charges: result.charges, capacityByMonth: result.capacityByMonth,
        capacityAfterByMonth: result.capacityAfterByMonth,
        monthlyPace: result.monthlyPace, recoveryMonths: recovery, goal: result.goal,
      })
    : null

  async function commit() {
    if (savingRef.current) return
    savingRef.current = true
    setBusy(true)
    setSaveError(null)
    try {
      await saveEntry(f, accounts)
    } catch {
      setSaveError('저장하지 못했습니다. 다시 시도해 주세요.')
      savingRef.current = false
      setBusy(false)
      return
    }
    onCommitted()
  }

  return (
    <section className="flex flex-col gap-4">
      <h2 className="text-xl font-bold">큰 지출 계산</h2>
      <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); calculate() }}>
        <AmountInput label="금액" value={f.amount} disabled={busy} onChange={(n) => set({ amount: n })} />
        <div className="flex flex-col gap-1">
          <label htmlFor={`${id}-acc`} className="text-base font-medium">결제수단</label>
          <select id={`${id}-acc`} disabled={busy} className={field} value={f.accountId}
            onChange={(e) => set({ accountId: e.target.value, months: 1 })}>
            <option value="">선택</option>
            {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
        </div>
        {cardExpense && (
          <div className="flex flex-col gap-1">
            <label htmlFor={`${id}-mon`} className="text-base font-medium">할부 개월</label>
            <select id={`${id}-mon`} disabled={busy} className={field} value={f.months}
              onChange={(e) => set({ months: Number(e.target.value) })}>
              <option value={1}>일시불</option>
              {Array.from({ length: 11 }, (_, i) => i + 2).map((m) => (
                <option key={m} value={m}>{m}개월</option>
              ))}
            </select>
          </div>
        )}
        <div className="flex flex-col gap-1">
          <label htmlFor={`${id}-cat`} className="text-base font-medium">카테고리</label>
          <select id={`${id}-cat`} disabled={busy} className={field} value={f.categoryId}
            onChange={(e) => set({ categoryId: e.target.value })}>
            <option value="">선택 안 함</option>
            {cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor={`${id}-date`} className="text-base font-medium">날짜</label>
          <input id={`${id}-date`} type="date" disabled={busy} className={field} value={f.date}
            onChange={(e) => set({ date: e.target.value })} />
        </div>
        {cfgError && <p role="alert" className="text-sm text-red-600">{cfgError}</p>}
        {!isValidDate(f.date) && <p role="alert" className="text-sm text-red-600">{DATE_ERROR}</p>}
        <button type="submit" disabled={!data || error !== null}
          className="rounded bg-blue-600 px-4 py-2 text-white disabled:opacity-50">
          계산하기
        </button>
      </form>

      {impact && result && (
        <>
          <ImpactReveal impact={impact} charges={result.charges} recoveryMonths={recovery}
            onRecoveryMonths={setRecovery} animate={result.animate} />
          {saveError && <p role="alert" className="text-sm text-red-600">{saveError}</p>}
          <div className="flex gap-2">
            <button type="button" disabled={busy} onClick={() => void commit()}
              className="rounded bg-red-600 px-4 py-2 text-white disabled:opacity-50">그래도 결제</button>
            <button type="button" onClick={onClose}
              className="rounded border border-gray-300 px-4 py-2">다시 생각하기</button>
          </div>
        </>
      )}
      {!impact && (
        <button type="button" onClick={onClose} className="self-start rounded border border-gray-300 px-4 py-2">
          닫기
        </button>
      )}
    </section>
  )
}
