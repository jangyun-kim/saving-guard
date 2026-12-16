import { render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import userEvent from '@testing-library/user-event'
import { db } from '@/db/db'
import { repo } from '@/db/repo'
import { lastNMonths } from '@/domain/analysis'
import type { Category, Transaction } from '@/domain/types'
import { localToday } from '@/ui/useMonthData'
import AnalysisPage from '@/ui/AnalysisPage'

const base = { updatedAt: 1, deleted: false }

beforeEach(async () => {
  await Promise.all(
    [db.accounts, db.categories, db.transactions, db.installments, db.goals, db.holdings, db.settings].map((t) => t.clear()),
  )
})

describe('AnalysisPage', () => {
  it('shows empty state with no transactions', async () => {
    render(<AnalysisPage />)
    expect(await screen.findByText(/아직 분석할 거래가 없어요/)).toBeInTheDocument()
    expect(screen.queryByText(/NaN/)).not.toBeInTheDocument()
  })

  it('renders table, suggestion and low-data notice', async () => {
    const [m1, m2, m3] = lastNMonths(localToday().slice(0, 7), 3)
    const cat: Category = { ...base, id: 'c1', name: '식비', kind: 'variable' }
    await repo.put('categories', cat)
    const mk = (id: string, month: string, amount: number): Transaction => ({
      ...base, id, date: `${month}-05`, type: 'expense', amount, accountId: 'a1', categoryId: 'c1', memo: '',
    })
    await repo.put('transactions', mk('t1', m1, 100000))
    await repo.put('transactions', mk('t2', m2, 100000))
    await repo.put('transactions', mk('t3', m3, 160000))
    render(<AnalysisPage />)
    expect(await screen.findByRole('table')).toBeInTheDocument()
    expect(screen.getByText(/▲/)).toBeInTheDocument()
    expect(screen.getByText(/최근 달이 평균보다 20% 이상 늘었어요/)).toBeInTheDocument()
    expect(screen.queryByText(/거래가 3개월 이상 쌓이면 정확해집니다/)).not.toBeInTheDocument()
  })

  it('shows notice when fewer than 3 months have data', async () => {
    const cat: Category = { ...base, id: 'c1', name: '식비', kind: 'variable' }
    await repo.put('categories', cat)
    await repo.put('transactions', {
      ...base, id: 't1', date: `${localToday().slice(0, 7)}-02`, type: 'expense', amount: 5000,
      accountId: 'a1', categoryId: 'c1', memo: '',
    } as Transaction)
    render(<AnalysisPage />)
    expect(await screen.findByText(/거래가 3개월 이상 쌓이면 정확해집니다/)).toBeInTheDocument()
  })

  it('Z4: load error shows a Korean message and retry recovers', async () => {
    const spy = vi.spyOn(repo, 'list').mockRejectedValueOnce(new Error('db down'))
    render(<AnalysisPage />)
    expect(await screen.findByText('데이터를 불러오지 못했습니다.')).toBeInTheDocument()
    spy.mockRestore()
    await userEvent.click(screen.getByRole('button', { name: '다시 시도' }))
    expect(await screen.findByText(/아직 분석할 거래가 없어요/)).toBeInTheDocument()
  })

  it('Z4: unmounting before load finishes does not update state', async () => {
    const err = vi.spyOn(console, 'error')
    const { unmount } = render(<AnalysisPage />)
    unmount()
    await new Promise((r) => setTimeout(r, 30))
    expect(err).not.toHaveBeenCalled()
    err.mockRestore()
  })

  it('C1: a refund shows up net in the category average', async () => {
    const [, , m3] = lastNMonths(localToday().slice(0, 7), 3)
    await repo.put('categories', { ...base, id: 'c1', name: '식비', kind: 'variable' } as Category)
    await repo.put('transactions', { ...base, id: 'e', date: `${m3}-05`, type: 'expense', amount: 90000, accountId: 'a1', categoryId: 'c1', memo: '' } as Transaction)
    await repo.put('transactions', { ...base, id: 'r', date: `${m3}-06`, type: 'income', amount: 30000, accountId: 'a1', categoryId: 'c1', memo: '' } as Transaction)
    render(<AnalysisPage />)
    await screen.findByRole('table')
    expect(screen.getByText('60,000원')).toBeInTheDocument() // last month = 90,000 - 30,000
  })
})
