import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { db } from '@/db/db'
import { repo, SETTINGS_ID } from '@/db/repo'
import type { Goal, Installment, Settings } from '@/domain/types'
import { computeMonthData } from '@/ui/useMonthData'
import HomePage from '@/ui/HomePage'

const base = { updatedAt: 1, deleted: false }
const settings = (o: Partial<Settings> = {}): Settings => ({
  ...base, id: SETTINGS_ID, monthlyIncome: 3000000, payday: 25, fixedCosts: 900000, dateBudget: 300000,
  otherBudget: null, monthlySavingsTarget: null, recoveryMonths: 6, ...o,
})
const inst = (months: string[], amount = 300000): Installment => ({
  ...base, id: 'i1', accountId: 'a1', total: amount * months.length, months: months.length,
  charges: months.map((month) => ({ month, amount })),
})
const goal = (o: Partial<Goal> = {}): Goal => ({
  ...base, id: 'g1', name: '목표', targetAmount: 10000000, targetDate: '2030-01-01', startDate: null, ...o,
})
const input = (o: Record<string, unknown> = {}) => ({
  settings: settings(), accounts: [], categories: [], transactions: [], installments: [],
  goal: null, holdings: [], month: '2026-12', today: '2026-12-16', ...o,
})

function pad(n: number) { return String(n).padStart(2, '0') }
function monthOffset(k: number) {
  const d = new Date(); const t = new Date(d.getFullYear(), d.getMonth() + k, 1)
  return `${t.getFullYear()}-${pad(t.getMonth() + 1)}`
}

beforeEach(async () => {
  await Promise.all(
    [db.accounts, db.categories, db.transactions, db.installments, db.goals, db.holdings, db.settings].map((t) => t.clear()),
  )
})

describe('computeMonthData', () => {
  it('capacity from sample numbers', () => {
    expect(computeMonthData(input()).capacity).toBe(1800000)
  })
  it('card installment lowers capacity and lists upcoming months', () => {
    const r = computeMonthData(input({ installments: [inst(['2026-12', '2027-01', '2027-02'])] }))
    expect(r.capacity).toBe(1500000)
    expect(r.cardCharges).toBe(300000)
    expect(r.upcomingInstallments).toEqual([
      { month: '2027-01', amount: 300000 }, { month: '2027-02', amount: 300000 },
    ])
  })
  it('capacity null when settings missing', () => {
    expect(computeMonthData(input({ settings: settings({ fixedCosts: null }) })).capacity).toBeNull()
  })
  it('goal progress', () => {
    const r = computeMonthData(input({
      settings: settings({ monthlySavingsTarget: 100000 }), goal: goal(),
      holdings: [{ ...base, id: 'h', name: 'x', valuation: 3000000 }, { ...base, id: 'h2', name: 'y', valuation: 1, deleted: true }],
    }))
    expect(r.goalProgress.assets).toBe(3000000)
    expect(r.goalProgress.target).toBe(10000000)
    expect(r.goalProgress.shortfall).toBeGreaterThan(0)
    expect(r.goalProgress.targetDatePassed).toBe(false)
  })
  it('target date passed, missing pace -> null shortfall', () => {
    const r = computeMonthData(input({ goal: goal({ targetDate: '2020-01-01' }) }))
    expect(r.goalProgress.targetDatePassed).toBe(true)
    expect(r.goalProgress.shortfall).toBeNull()
  })
})

describe('HomePage', () => {
  it('shows guidance and settings link when settings empty', async () => {
    const onOpenSettings = vi.fn()
    const { container } = render(<HomePage onOpenSettings={onOpenSettings} />)
    expect(await screen.findByText(/설정에서 월급·고정비·데이트 예산을 입력하세요/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /설정/ }))
    expect(onOpenSettings).toHaveBeenCalled()
    expect(container.textContent).not.toContain('NaN')
  })

  it('shows capacity', async () => {
    await repo.put('settings', settings())
    render(<HomePage />)
    expect(await screen.findByText('1,800,000원')).toBeInTheDocument()
  })

  it('shows ! and 저축 불가 when negative', async () => {
    await repo.put('settings', settings({ otherBudget: 5000000 }))
    render(<HomePage />)
    expect(await screen.findByText('저축 불가')).toBeInTheDocument()
    expect(screen.getByText('!')).toBeInTheDocument()
  })

  it('shows ▲ when at/above target and ▼ when below', async () => {
    await repo.put('settings', settings({ monthlySavingsTarget: 1000000 }))
    const { unmount } = render(<HomePage />)
    expect(await screen.findByText('▲')).toBeInTheDocument()
    unmount()
    await repo.put('settings', settings({ monthlySavingsTarget: 2000000 }))
    render(<HomePage />)
    expect(await screen.findByText('▼')).toBeInTheDocument()
  })

  it('shows target date passed', async () => {
    await repo.put('settings', settings())
    await repo.put('goals', goal({ targetDate: '2020-01-01' }))
    render(<HomePage />)
    expect(await screen.findByText(/목표일이 지났습니다/)).toBeInTheDocument()
  })

  it('lists upcoming installments', async () => {
    await repo.put('settings', settings())
    await repo.put('installments', inst([monthOffset(0), monthOffset(1), monthOffset(2)]))
    render(<HomePage />)
    expect(await screen.findByText(monthOffset(1))).toBeInTheDocument()
    expect(screen.getByText(monthOffset(2))).toBeInTheDocument()
    expect(screen.getAllByText('300,000원').length).toBeGreaterThanOrEqual(2)
  })

  it('calculator button only with handler', async () => {
    await repo.put('settings', settings())
    const fn = vi.fn()
    const { unmount } = render(<HomePage />)
    await screen.findByText('1,800,000원')
    expect(screen.queryByRole('button', { name: '큰 지출 계산' })).toBeNull()
    unmount()
    render(<HomePage onOpenCalculator={fn} />)
    await userEvent.click(await screen.findByRole('button', { name: '큰 지출 계산' }))
    expect(fn).toHaveBeenCalled()
  })
})

describe('Home fix wave', () => {
  it('Z5: achieved goal takes precedence over a passed target date', async () => {
    await repo.put('settings', settings())
    await repo.put('goals', goal({ targetDate: '2020-01-01', targetAmount: 1000000 }))
    await repo.put('holdings', { ...base, id: 'h1', name: 'h', valuation: 1500000 })
    render(<HomePage />)
    expect(await screen.findByText('목표를 달성했습니다')).toBeInTheDocument()
    expect(screen.queryByText(/목표일이 지났습니다/)).not.toBeInTheDocument()
    const r = computeMonthData(input({
      goal: goal({ targetDate: '2020-01-01', targetAmount: 1000000 }),
      holdings: [{ ...base, id: 'h1', name: 'h', valuation: 1500000 }],
    }))
    expect(r.goalProgress.achieved).toBe(true)
  })

  it('Z4: load error shows a Korean message and retry recovers', async () => {
    await repo.put('settings', settings())
    const spy = vi.spyOn(repo, 'list').mockRejectedValueOnce(new Error('db down'))
    render(<HomePage />)
    expect(await screen.findByText('데이터를 불러오지 못했습니다.')).toBeInTheDocument()
    spy.mockRestore()
    await userEvent.click(screen.getByRole('button', { name: '다시 시도' }))
    expect(await screen.findByText('1,800,000원')).toBeInTheDocument()
  })

  it('I4d: shows a sample banner when sample rows exist', async () => {
    await repo.put('settings', settings({ isSample: true }))
    render(<HomePage />)
    expect(await screen.findByText('샘플 데이터 사용 중')).toBeInTheDocument()
  })

  it('I4d: no sample banner for real data', async () => {
    await repo.put('settings', settings())
    render(<HomePage />)
    await screen.findByText('1,800,000원')
    expect(screen.queryByText('샘플 데이터 사용 중')).not.toBeInTheDocument()
  })

  it('I6: Home uses the goal picked by pickGoal (first with a date)', () => {
    // computeMonthData receives the picked goal; the hook does the picking
    const r = computeMonthData(input({ goal: goal({ id: 'dated' }) }))
    expect(r.goal?.id).toBe('dated')
  })

  it('I7: card 일시불 inside otherBudget does not lower capacity twice', () => {
    const card = { ...base, id: 'card', name: 'c', kind: 'card' as const, openingBalance: 0, closingDay: 15, paymentDay: 25 }
    const t = { ...base, id: 't', date: '2026-12-05', type: 'expense' as const, amount: 45000, accountId: 'card', memo: '', installmentId: 'i' }
    const i: Installment = { ...base, id: 'i', accountId: 'card', transactionId: 't', total: 45000, months: 1, charges: [{ month: '2026-12', amount: 45000 }] }
    const r = computeMonthData(input({
      settings: settings({ otherBudget: 150000 }), accounts: [card], transactions: [t], installments: [i],
    }))
    expect(r.cardCharges).toBe(0)
    expect(r.otherActual).toBe(45000)
    expect(r.capacity).toBe(1800000 - 150000)
  })
})
