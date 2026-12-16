import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'
import { db } from '@/db/db'
import { repo } from '@/db/repo'
import type { Goal, Settings } from '@/domain/types'
import AllocationPanel from '@/ui/AllocationPanel'

const DISCLAIMER = '일반 원칙에 따른 참고용이며 투자 자문이 아닙니다'

beforeEach(async () => {
  await Promise.all(
    [db.accounts, db.categories, db.transactions, db.installments, db.goals, db.holdings, db.settings].map((t) => t.clear()),
  )
})

async function seed(o: Partial<Settings> = {}) {
  const s = await repo.getSettings()
  // I6: allocation is based on this month's capacity, so income/date budget are needed too
  await repo.put('settings', {
    ...s, monthlyIncome: 3000000, dateBudget: 300000, monthlySavingsTarget: 1200000, fixedCosts: 900000, otherBudget: null, ...o,
  })
  const d = new Date()
  const target = `${d.getFullYear() + 5}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  await repo.put('goals', { id: 'g1', updatedAt: 1, deleted: false, name: '목표', targetAmount: 50000000, targetDate: target, startDate: null } as Goal)
}

function amounts() {
  const rows = within(screen.getByRole('table')).getAllByRole('row').slice(1)
  return rows.map((r) => Number(within(r).getAllByRole('cell')[1].textContent!.replace(/[^0-9]/g, '')))
}

describe('AllocationPanel', () => {
  it('shows prompt and disclaimer when settings missing', async () => {
    render(<AllocationPanel />)
    expect(await screen.findByText(/설정에서/)).toBeInTheDocument()
    expect(screen.getByText(DISCLAIMER)).toBeInTheDocument()
    expect(screen.queryByText(/NaN/)).not.toBeInTheDocument()
    expect(screen.queryByRole('table')).not.toBeInTheDocument()
  })
  it('renders table summing to savings target, with disclaimer', async () => {
    await seed()
    render(<AllocationPanel />)
    await screen.findByRole('table')
    expect(amounts().reduce((a, b) => a + b, 0)).toBe(1200000)
    expect(screen.getByText(DISCLAIMER)).toBeInTheDocument()
    expect(screen.queryByText(/NaN/)).not.toBeInTheDocument()
  })
  it("percentages sum to 100", async () => {
    await seed()
    render(<AllocationPanel />)
    await screen.findByRole("table")
    const rows = within(screen.getByRole("table")).getAllByRole("row").slice(1)
    const t = rows.map((r) => parseInt(within(r).getAllByRole("cell")[2].textContent!, 10)).reduce((a, b) => a + b, 0)
    expect(t).toBe(100)
  })
  it('changing risk changes ETF/stock amounts', async () => {
    await seed()
    render(<AllocationPanel />)
    await screen.findByRole('table')
    const before = amounts()
    await userEvent.selectOptions(screen.getByLabelText('위험 성향'), 'growth')
    const after = amounts()
    expect(after[3]).not.toBe(before[3])
    expect(after[4]).not.toBe(before[4])
    expect(after.reduce((a, b) => a + b, 0)).toBe(1200000)
  })

  it('I6: capacity below the target -> splits capacity and warns with both numbers', async () => {
    await seed({ monthlyIncome: 2100000 }) // capacity 2,100,000 - 900,000 - 300,000 = 900,000
    render(<AllocationPanel />)
    await screen.findByRole('table')
    expect(amounts().reduce((a, b) => a + b, 0)).toBe(900000)
    const warn = screen.getByRole('note')
    expect(warn).toHaveTextContent('900,000원')
    expect(warn).toHaveTextContent('1,200,000원')
  })
  it('I6: capacity unknown -> asks for income/date budget', async () => {
    await seed({ monthlyIncome: null })
    render(<AllocationPanel />)
    expect(await screen.findByText(/월급/)).toBeInTheDocument()
    expect(screen.queryByRole('table')).not.toBeInTheDocument()
  })
  it('I6: no capacity -> nothing to allocate, no NaN', async () => {
    await seed({ monthlyIncome: 1000000 })
    render(<AllocationPanel />)
    expect(await screen.findByText(/배분할 금액이 없어요/)).toBeInTheDocument()
    expect(screen.queryByText(/NaN/)).not.toBeInTheDocument()
  })
})
