import { useCallback, useEffect, useRef, useState } from 'react'
import { repo } from '@/db/repo'
import { actualOtherSpend, cardChargesForMonth, monthlyCapacity } from '@/domain/budget'
import { pickGoal, projectGoal } from '@/domain/goal'
import type { Account, Category, Goal, Holding, Installment, Settings, Transaction } from '@/domain/types'

export interface MonthData {
  settings: Settings | null
  capacity: number | null
  cardCharges: number
  otherActual: number
  upcomingInstallments: { month: string; amount: number }[]
  goal: Goal | null
  goalProgress: GoalProgress
  /** true when any live sample row (or sample settings) exists */
  sampleActive: boolean
}

export interface GoalProgress {
  assets: number
  target: number | null
  shortfall: number | null
  targetDatePassed: boolean
  achieved: boolean
}

export interface MonthInput {
  settings: Settings | null
  accounts: Account[]
  categories: Category[]
  transactions: Transaction[]
  installments: Installment[]
  goal: Goal | null
  holdings: Holding[]
  month: string
  today: string
  sampleActive?: boolean
}

const pad = (n: number) => String(n).padStart(2, '0')

export function localToday(d = new Date()): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

function addMonths(month: string, k: number): string {
  const [y, m] = month.split('-').map(Number)
  const d = new Date(y, m - 1 + k, 1)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`
}

export function computeMonthData(i: MonthInput): MonthData {
  const { settings, goal } = i
  const cardCharges = cardChargesForMonth(i.installments, i.categories, i.transactions, i.month)
  const otherActual = actualOtherSpend(i.transactions, i.accounts, i.categories, i.month, i.installments)
  const capacity = settings ? monthlyCapacity(settings, { cardCharges, otherActual }) : null

  const upcomingInstallments: { month: string; amount: number }[] = []
  for (let k = 1; k <= 36 && upcomingInstallments.length < 6; k++) {
    const month = addMonths(i.month, k)
    const amount = cardChargesForMonth(i.installments, i.categories, i.transactions, month)
    if (amount !== 0) upcomingInstallments.push({ month, amount })
  }

  const assets = i.holdings.filter((h) => !h.deleted).reduce((s, h) => s + h.valuation, 0)
  const target = goal?.targetAmount ?? null
  const pace = settings?.monthlySavingsTarget ?? null
  let shortfall: number | null = null
  if (goal && target !== null && goal.targetDate && pace !== null) {
    shortfall = projectGoal({
      currentAssets: assets, monthlyPace: pace, targetAmount: target, targetDate: goal.targetDate, today: i.today,
    }).shortfall
  }
  const targetDatePassed = !!goal?.targetDate && goal.targetDate < i.today
  const achieved = target !== null && target > 0 && assets >= target

  return {
    settings, capacity, cardCharges, otherActual, upcomingInstallments, goal,
    goalProgress: { assets, target, shortfall, targetDatePassed, achieved },
    sampleActive: i.sampleActive ?? false,
  }
}

const EMPTY_PROGRESS: GoalProgress = { assets: 0, target: null, shortfall: null, targetDatePassed: false, achieved: false }

export const LOAD_ERROR = '데이터를 불러오지 못했습니다.'

export function useMonthData(month: string) {
  const [data, setData] = useState<MonthData | null>(null)
  const [error, setError] = useState<string | null>(null)
  const alive = useRef(true)
  const seq = useRef(0)

  const reload = useCallback(async () => {
    const my = ++seq.current
    setError(null)
    try {
      const [settings, accounts, categories, transactions, installments, goals, holdings] = await Promise.all([
        repo.getSettings(),
        repo.list<Account>('accounts'),
        repo.list<Category>('categories'),
        repo.list<Transaction>('transactions'),
        repo.list<Installment>('installments'),
        repo.list<Goal>('goals'),
        repo.list<Holding>('holdings'),
      ])
      if (!alive.current || my !== seq.current) return // unmounted or superseded
      const sampleActive = !!settings.isSample ||
        [accounts, categories, transactions, installments, goals, holdings].some((rows) => rows.some((r) => r.isSample))
      setData(computeMonthData({
        settings, accounts, categories, transactions, installments,
        goal: pickGoal(goals), holdings, month, today: localToday(), sampleActive,
      }))
    } catch {
      if (alive.current && my === seq.current) setError(LOAD_ERROR)
    }
  }, [month])

  useEffect(() => {
    alive.current = true
    void reload()
    return () => { alive.current = false }
  }, [reload])

  return {
    loading: data === null && error === null,
    error,
    settings: data?.settings ?? null,
    capacity: data?.capacity ?? null,
    cardCharges: data?.cardCharges ?? 0,
    otherActual: data?.otherActual ?? 0,
    upcomingInstallments: data?.upcomingInstallments ?? [],
    goal: data?.goal ?? null,
    goalProgress: data?.goalProgress ?? EMPTY_PROGRESS,
    sampleActive: data?.sampleActive ?? false,
    reload,
  }
}
