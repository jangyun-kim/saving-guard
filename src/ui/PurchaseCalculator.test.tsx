import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { db } from '@/db/db'
import { repo, SETTINGS_ID } from '@/db/repo'
import type { Account, Category, Goal, Holding, Installment, Settings, Transaction } from '@/domain/types'
import { formatKRW } from '@/domain/money'
import { computeMonthData } from '@/ui/useMonthData'
import PurchaseCalculator from '@/ui/PurchaseCalculator'

const base = { updatedAt: 1, deleted: false }
const settings = (o: Partial<Settings> = {}): Settings => ({
  ...base, id: SETTINGS_ID, monthlyIncome: 3000000, payday: 25, fixedCosts: 900000, dateBudget: 300000,
  otherBudget: null, monthlySavingsTarget: 1200000, recoveryMonths: 6, ...o,
})
const acct = (o: Partial<Account>): Account => ({
  ...base, id: 'a', name: 'A', kind: 'checking', openingBalance: 0, ...o,
})

beforeEach(async () => {
  await Promise.all(
    [db.accounts, db.categories, db.transactions, db.installments, db.goals, db.holdings, db.settings].map((t) =>
      t.clear(),
    ),
  )
  await repo.put('settings', settings())
  await repo.put('accounts', acct({ id: 'sal', name: '월급통장', bucket: 'salary' }))
  await repo.put('accounts', acct({ id: 'card', name: '신용카드', kind: 'card', closingDay: 15, paymentDay: 25 }))
  await repo.put('categories', { ...base, id: 'food', name: '식비', kind: 'variable' } as Category)
})
afterEach(() => {
  vi.unstubAllGlobals()
})

const onPaceGoal = (): Goal => ({
  ...base, id: 'g1', name: '목표', targetAmount: 10000000, targetDate: '2031-12-01', startDate: null,
})
const txs = () => repo.list<Transaction>('transactions')
const insts = () => repo.list<Installment>('installments')

async function setup(o: { amount?: string; account?: string; months?: string } = {}) {
  const user = userEvent.setup()
  const onClose = vi.fn()
  const onCommitted = vi.fn()
  render(<PurchaseCalculator onClose={onClose} onCommitted={onCommitted} />)
  await screen.findByRole('option', { name: '신용카드' })
  fireEvent.change(screen.getByLabelText('날짜'), { target: { value: '2026-12-10' } })
  if (o.amount) await user.type(screen.getByLabelText('금액'), o.amount)
  await user.selectOptions(screen.getByLabelText('결제수단'), o.account ?? 'card')
  if (o.months) await user.selectOptions(screen.getByLabelText('할부 개월'), o.months)
  return { user, onClose, onCommitted }
}
const calc = () => screen.getByRole('button', { name: '계산하기' })

describe('PurchaseCalculator', () => {
  it('shows before/after, erased months, delay and recovery with N selector', async () => {
    // I2: the delay line needs a goal that the current pace reaches
    await repo.put('goals', onPaceGoal())
    const { user } = await setup({ amount: '900000', months: '3' })
    await user.click(calc())
    expect((await screen.findAllByText(/1,800,000원/)).length).toBeGreaterThan(0)
    expect(screen.getAllByText(/1,500,000원/).length).toBeGreaterThan(0)
    expect(screen.getByText(/저축 0\.5개월치 증발/)).toBeInTheDocument()
    expect(screen.getByText(/목표 도달 약 0\.8개월 지연/)).toBeInTheDocument()
    expect(screen.getByText(/매월 \+150,000원/)).toBeInTheDocument()
    expect(screen.getByText('투자 수익률은 반영하지 않은 단순 계산입니다.')).toBeInTheDocument()
    expect(screen.getByText('2027-01')).toBeInTheDocument()
    expect(screen.getByText('2027-02')).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('저축 가능 금액이 1,800,000원에서 1,500,000원으로 줄어듭니다')
    await user.selectOptions(screen.getByLabelText('복구 기간'), '3')
    expect(screen.getByText(/매월 \+300,000원/)).toBeInTheDocument()
    await user.selectOptions(screen.getByLabelText('복구 기간'), '12')
    expect(screen.getByText(/매월 \+75,000원/)).toBeInTheDocument()
    expect(document.body.textContent).not.toMatch(/CRITICAL/i)
  })

  it('omits delay line when no savings target', async () => {
    await repo.put('settings', settings({ monthlySavingsTarget: null }))
    const { user } = await setup({ amount: '900000', months: '3' })
    await user.click(calc())
    await screen.findByText(/저축 0\.5개월치 증발/)
    expect(screen.queryByText(/목표 도달/)).not.toBeInTheDocument()
  })

  it('다시 생각하기 saves nothing and closes', async () => {
    const { user, onClose } = await setup({ amount: '900000', months: '3' })
    await user.click(calc())
    await user.click(await screen.findByRole('button', { name: '다시 생각하기' }))
    expect(onClose).toHaveBeenCalled()
    expect(await txs()).toHaveLength(0)
    expect(await insts()).toHaveLength(0)
  })

  it('그래도 결제 saves one tx + 3 charges once even on double click', async () => {
    const { user, onCommitted } = await setup({ amount: '900000', months: '3' })
    await user.click(calc())
    const btn = await screen.findByRole('button', { name: '그래도 결제' })
    fireEvent.click(btn)
    fireEvent.click(btn)
    await waitFor(() => expect(onCommitted).toHaveBeenCalled())
    expect(await txs()).toHaveLength(1)
    const i = await insts()
    expect(i).toHaveLength(1)
    expect(i[0].charges).toHaveLength(3)
    expect(onCommitted).toHaveBeenCalledTimes(1)
  })

  it('shows error and stays when save fails', async () => {
    const { user, onCommitted } = await setup({ amount: '900000', months: '3' })
    await user.click(calc())
    const spy = vi.spyOn(repo, 'addPurchase').mockRejectedValueOnce(new Error('boom'))
    await user.click(await screen.findByRole('button', { name: '그래도 결제' }))
    expect(await screen.findByText('저장하지 못했습니다. 다시 시도해 주세요.')).toBeInTheDocument()
    expect(onCommitted).not.toHaveBeenCalled()
    spy.mockRestore()
  })

  it('no capacity shows 저축 불가 without NaN/Infinity', async () => {
    await repo.put('settings', settings({ dateBudget: 2400000 }))
    const { user } = await setup({ amount: '100000', account: 'sal' })
    await user.click(calc())
    expect(await screen.findByText(/이번 달 저축 불가/)).toBeInTheDocument()
    expect(document.body.textContent).not.toMatch(/NaN|Infinity/)
  })

  it('incomplete settings shows guidance', async () => {
    await repo.put('settings', settings({ monthlyIncome: null }))
    const { user } = await setup({ amount: '100000', account: 'sal' })
    await user.click(calc())
    expect(await screen.findByText(/월급·고정비·데이트 예산/)).toBeInTheDocument()
    expect(document.body.textContent).not.toMatch(/NaN|Infinity/)
  })

  it.each(['0', '-1', '1.5', ''])('invalid amount %j disables calculate', async (bad) => {
    const { user } = await setup({ amount: bad, account: 'sal' })
    expect(calc()).toBeDisabled()
    await user.click(calc())
    expect(screen.queryByRole('button', { name: '그래도 결제' })).not.toBeInTheDocument()
  })

  it('empty or impossible date disables calculate and computes nothing', async () => {
    const { user } = await setup({ amount: '100000', account: 'sal' })
    for (const bad of ['', '2026-02-31']) {
      fireEvent.change(screen.getByLabelText('날짜'), { target: { value: bad } })
      expect(calc()).toBeDisabled()
      await user.click(calc())
      expect(screen.queryByRole('status')).not.toBeInTheDocument()
    }
    expect(screen.getAllByText('날짜를 확인하세요').length).toBeGreaterThan(0)
  })

  it('card without billing days shows error and computes nothing', async () => {
    await repo.put('accounts', acct({ id: 'bad', name: '미설정카드', kind: 'card' }))
    const user = userEvent.setup()
    render(<PurchaseCalculator onClose={() => {}} onCommitted={() => {}} />)
    await screen.findByRole('option', { name: '미설정카드' })
    await user.type(screen.getByLabelText('금액'), '100000')
    await user.selectOptions(screen.getByLabelText('결제수단'), 'bad')
    expect(screen.getByText('카드의 마감일/결제일을 설정에서 입력하세요')).toBeInTheDocument()
    expect(calc()).toBeDisabled()
  })

  it('impact-fire class present normally, absent with reduced motion', async () => {
    const a = await setup({ amount: '900000', months: '3' })
    await a.user.click(calc())
    await screen.findByRole('button', { name: '그래도 결제' })
    expect(document.querySelector('.impact-fire')).not.toBeNull()
  })

  it('reduced motion removes impact-fire', async () => {
    vi.stubGlobal('matchMedia', (q: string) => ({
      matches: q.includes('reduce'), media: q, addEventListener() {}, removeEventListener() {},
    }))
    const a = await setup({ amount: '900000', months: '3' })
    await a.user.click(calc())
    await screen.findByRole('button', { name: '그래도 결제' })
    expect(document.querySelector('.impact-fire')).toBeNull()
  })

  it('I1: salary purchase inside the other budget does not change capacity', async () => {
    await repo.put('settings', settings({ otherBudget: 150000 }))
    const { user } = await setup({ amount: '100000', account: 'sal' })
    await user.click(calc())
    expect(await screen.findByText(/저축 가능 금액이 줄지 않습니다/)).toBeInTheDocument()
    expect(screen.getAllByText(formatKRW(1800000 - 150000)).length).toBe(2) // before == after
    expect(screen.queryByText(/개월치 증발/)).not.toBeInTheDocument()
  })

  it('I1: purchase from the date account does not change capacity', async () => {
    await repo.put('accounts', acct({ id: 'date', name: '데이트통장', bucket: 'date' }))
    const { user } = await setup({ amount: '50000', account: 'date' })
    await user.click(calc())
    expect(await screen.findByText(/저축 가능 금액이 줄지 않습니다/)).toBeInTheDocument()
  })

  it('I1: after 그래도 결제, Home capacity equals the calculator "after"', async () => {
    await repo.put('settings', settings({ otherBudget: 150000 }))
    const { user, onCommitted } = await setup({ amount: '400000', account: 'sal' })
    await user.click(calc())
    // before = 1,800,000 - max(150,000, 0); after = 1,800,000 - max(150,000, 400,000)
    const after = 1800000 - 400000
    expect(await screen.findByRole('status')).toHaveTextContent(`${formatKRW(1800000 - 150000)}에서 ${formatKRW(after)}으로`)
    await user.click(screen.getByRole('button', { name: '그래도 결제' }))
    await waitFor(() => expect(onCommitted).toHaveBeenCalled())
    const home = computeMonthData({
      settings: await repo.getSettings(), accounts: await repo.list<Account>('accounts'),
      categories: await repo.list<Category>('categories'), transactions: await txs(), installments: await insts(),
      goal: null, holdings: [], month: '2026-12', today: '2026-12-16',
    })
    expect(home.capacity).toBe(after)
  })

  it('I1: card 일시불 hits the use month like Home does', async () => {
    await repo.put('settings', settings({ otherBudget: 0 }))
    const { user } = await setup({ amount: '45000' }) // card, 2026-12-10, 일시불
    await user.click(calc())
    expect(await screen.findByRole('status')).toHaveTextContent(`${formatKRW(1800000)}에서 ${formatKRW(1800000 - 45000)}으로`)
    expect(screen.getByText('2026-12 저축 가능 금액')).toBeInTheDocument()
  })

  it('I2: no goal -> no delay line even with a savings target', async () => {
    const { user } = await setup({ amount: '900000', months: '3' })
    await user.click(calc())
    await screen.findByText(/개월치 증발/)
    expect(screen.queryByText(/목표 도달/)).not.toBeInTheDocument()
    expect(screen.queryByText(/목표 미달 예상 금액/)).not.toBeInTheDocument()
  })

  it('I2: goal already missed at current pace -> shortfall before/after instead of delay', async () => {
    await repo.put('goals', { ...onPaceGoal(), targetAmount: 900000000, targetDate: '2027-12-16' })
    await repo.put('holdings', { ...base, id: 'h', name: 'h', valuation: 1000 } as Holding)
    const { user } = await setup({ amount: '900000', months: '3' })
    await user.click(calc())
    expect(await screen.findByText(/목표 미달 예상 금액/)).toBeInTheDocument()
    expect(screen.queryByText(/목표 도달/)).not.toBeInTheDocument()
    expect(document.body.textContent).not.toMatch(/\d\.\d+원/)
  })
})
