import { useCallback, useEffect, useState } from 'react'
import { repo } from '@/db/repo'
import { newId } from '@/domain/ids'
import { pickGoal } from '@/domain/goal'
import type { Goal, Settings } from '@/domain/types'
import AccountsSection from '@/ui/AccountsSection'
import CategoriesSection from '@/ui/CategoriesSection'
import HoldingsSection from '@/ui/HoldingsSection'
import BackupSection from '@/ui/BackupSection'
import SyncPanel from '@/ui/SyncPanel'
import SampleSection from '@/ui/SampleSection'
import AmountInput from '@/ui/components/AmountInput'
import DayInput, { parseDay } from '@/ui/components/DayInput'

const input = 'rounded border border-gray-300 px-3 py-2 text-base'
const btn = 'rounded bg-blue-600 px-4 py-2 text-base font-medium text-white'

type Draft = {
  monthlyIncome: number | null
  fixedCosts: number | null
  dateBudget: number | null
  otherBudget: number | null
  monthlySavingsTarget: number | null
  payday: string
  recoveryMonths: 3 | 6 | 12
  goalName: string
  goalAmount: number | null
  goalDate: string
}
const EMPTY: Draft = {
  monthlyIncome: null, fixedCosts: null, dateBudget: null, otherBudget: null,
  monthlySavingsTarget: null, payday: '', recoveryMonths: 6,
  goalName: '', goalAmount: null, goalDate: '',
}

export default function SettingsPage() {
  const [loaded, setLoaded] = useState(false)
  const [draft, setDraft] = useState<Draft>(EMPTY)
  const [settings, setSettings] = useState<Settings | null>(null)
  const [goal, setGoal] = useState<Goal | null>(null)
  const [invalid, setInvalid] = useState<Record<string, boolean>>({})
  const [saved, setSaved] = useState(false)
  const [saveError, setSaveError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [confirmGoalDelete, setConfirmGoalDelete] = useState(false)

  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => {
    setDraft((d) => ({ ...d, [k]: v }))
    setSaved(false)
    setSaveError('')
  }
  const flag = (k: string) => (b: boolean) => setInvalid((i) => ({ ...i, [k]: b }))

  const load = useCallback(async () => {
    const s = await repo.getSettings()
    const goals = await repo.list<Goal>('goals')
    const g = pickGoal(goals)
    setSettings(s)
    setGoal(g)
    setDraft({
      monthlyIncome: s.monthlyIncome, fixedCosts: s.fixedCosts, dateBudget: s.dateBudget,
      otherBudget: s.otherBudget, monthlySavingsTarget: s.monthlySavingsTarget,
      payday: s.payday === null ? '' : String(s.payday), recoveryMonths: s.recoveryMonths,
      goalName: g?.name ?? '', goalAmount: g?.targetAmount ?? null, goalDate: g?.targetDate ?? '',
    })
    setInvalid({})
    setLoaded(true)
  }, [])

  useEffect(() => { void load() }, [load])

  async function save() {
    setSaved(false)
    const payday = draft.payday.trim() === '' ? null : parseDay(draft.payday)
    if (draft.payday.trim() !== '' && payday === null) return setSaveError('급여일은 1~31 사이로 입력해 주세요.')
    if (Object.values(invalid).some(Boolean)) return setSaveError('잘못된 입력을 먼저 고쳐 주세요.')
    const hasGoal = draft.goalName.trim() !== '' || draft.goalAmount !== null || draft.goalDate !== ''
    if (!hasGoal && goal) {
      return setSaveError('목표를 지우려면 아래 [목표 삭제] 버튼을 누르세요. 저장하지 않았습니다.')
    }
    setSaveError('')
    // Saving real settings drops the sample flag so disabling the sample later keeps these values.
    const { isSample: _sample, ...base } = settings ?? (await repo.getSettings())
    void _sample
    const next: Settings = {
      ...base,
      monthlyIncome: draft.monthlyIncome, payday, fixedCosts: draft.fixedCosts,
      dateBudget: draft.dateBudget, otherBudget: draft.otherBudget,
      monthlySavingsTarget: draft.monthlySavingsTarget, recoveryMonths: draft.recoveryMonths,
    }
    await repo.put('settings', next)
    const name = draft.goalName.trim()
    const targetDate = draft.goalDate || null
    const goalChanged = !goal || goal.name !== name || goal.targetAmount !== draft.goalAmount || goal.targetDate !== targetDate
    if (hasGoal && goalChanged) {
      // an edited goal is the user's own (no isSample), like settings above
      await repo.put<Goal>('goals', {
        id: goal?.id ?? newId(), updatedAt: 0, deleted: false, startDate: goal?.startDate ?? null,
        name, targetAmount: draft.goalAmount, targetDate,
      })
    }
    await load()
    setSaved(true)
  }

  async function deleteGoal() {
    if (!goal) return
    await repo.remove('goals', goal.id)
    setConfirmGoalDelete(false)
    setGoal(null)
    // only the goal fields are cleared; other unsaved edits stay
    setDraft((d) => ({ ...d, goalName: '', goalAmount: null, goalDate: '' }))
    setSaveError('')
  }

  async function onSampleChanged() {
    await load()
    setReloadKey((k) => k + 1)
  }

  if (!loaded) return <p>불러오는 중…</p>

  return (
    <div className="mx-auto flex max-w-xl flex-col gap-8">
      <h2 className="text-xl font-bold">설정</h2>

      <section className="flex flex-col gap-4">
        <h3 className="text-lg font-bold">월 기준 금액</h3>
        <AmountInput label="월급(세후)" value={draft.monthlyIncome} onChange={(n) => set('monthlyIncome', n)} onInvalid={flag('income')} />
        <DayInput label="급여일" text={draft.payday} onText={(t) => set('payday', t)} />
        <AmountInput label="고정비 합계" value={draft.fixedCosts} onChange={(n) => set('fixedCosts', n)} onInvalid={flag('fixed')} allowZero />
        <AmountInput label="데이트 예산" value={draft.dateBudget} onChange={(n) => set('dateBudget', n)} onInvalid={flag('date')} allowZero />
        <AmountInput label="기타 지출 월 예산" value={draft.otherBudget} onChange={(n) => set('otherBudget', n)} onInvalid={flag('other')} allowZero />
        <AmountInput label="월 목표 저축액" value={draft.monthlySavingsTarget} onChange={(n) => set('monthlySavingsTarget', n)} onInvalid={flag('savings')} />
        <div className="flex flex-col gap-1">
          <label htmlFor="recovery" className="text-base font-medium">복구 기간</label>
          <select id="recovery" className={input} value={draft.recoveryMonths}
            onChange={(e) => set('recoveryMonths', Number(e.target.value) as 3 | 6 | 12)}>
            <option value={3}>3개월</option>
            <option value={6}>6개월</option>
            <option value={12}>12개월</option>
          </select>
        </div>
      </section>

      <section className="flex flex-col gap-4">
        <h3 className="text-lg font-bold">목표</h3>
        <div className="flex flex-col gap-1">
          <label htmlFor="goal-name" className="text-base font-medium">목표 이름</label>
          <input id="goal-name" className={input} value={draft.goalName} onChange={(e) => set('goalName', e.target.value)} />
        </div>
        <AmountInput label="목표 금액" value={draft.goalAmount} onChange={(n) => set('goalAmount', n)} onInvalid={flag('goalAmount')} />
        <div className="flex flex-col gap-1">
          <label htmlFor="goal-date" className="text-base font-medium">목표일</label>
          <input id="goal-date" type="date" className={input} value={draft.goalDate} onChange={(e) => set('goalDate', e.target.value)} />
        </div>
        {goal && !confirmGoalDelete && (
          <button type="button" className="self-start rounded border border-red-300 px-4 py-2 text-red-700"
            onClick={() => setConfirmGoalDelete(true)}>목표 삭제</button>
        )}
        {goal && confirmGoalDelete && (
          <div role="alertdialog" aria-label="목표 삭제 확인" className="flex flex-col gap-2 rounded border border-red-300 p-3">
            <p>저장된 목표를 삭제할까요?</p>
            <div className="flex gap-2">
              <button type="button" className="rounded bg-red-600 px-4 py-2 text-white" onClick={() => void deleteGoal()}>삭제 확인</button>
              <button type="button" className="rounded border border-gray-300 px-4 py-2" onClick={() => setConfirmGoalDelete(false)}>취소</button>
            </div>
          </div>
        )}
      </section>

      <div className="flex flex-col gap-2">
        <button type="button" className={btn} onClick={() => void save()}>저장</button>
        {saved && <p role="status" className="text-green-700">저장되었습니다</p>}
        {saveError && <p role="alert" className="text-red-600">{saveError}</p>}
      </div>

      <AccountsSection reloadKey={reloadKey} />
      <CategoriesSection reloadKey={reloadKey} />
      <HoldingsSection reloadKey={reloadKey} />
      <SampleSection onChanged={onSampleChanged} />

      <BackupSection onImported={() => void onSampleChanged()} />

      <SyncPanel onChanged={() => void onSampleChanged()} />
    </div>
  )
}
