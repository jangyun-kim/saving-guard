import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { db } from '@/db/db'
import { repo } from '@/db/repo'
import { actualOtherSpend } from '@/domain/budget'
import type { Account, Category, Installment, Transaction } from '@/domain/types'
import QuickEntry from '@/ui/QuickEntry'

const base = { updatedAt: 0, deleted: false }
const acct = (o: Partial<Account>): Account => ({
  ...base, id: 'a', name: 'A', kind: 'checking', openingBalance: 0, ...o,
})
const cat = (id: string, name: string, kind: Category['kind']): Category => ({ ...base, id, name, kind })

beforeEach(async () => {
  await Promise.all(
    [db.accounts, db.categories, db.transactions, db.installments, db.goals, db.holdings, db.settings].map((t) =>
      t.clear(),
    ),
  )
  await repo.put('accounts', acct({ id: 'sal', name: '월급통장', bucket: 'salary' }))
  await repo.put('accounts', acct({ id: 'sav', name: '저축통장' }))
  await repo.put('accounts', acct({ id: 'card', name: '신용카드', kind: 'card', closingDay: 15, paymentDay: 25 }))
  await repo.put('categories', cat('food', '식비', 'variable'))
  await repo.put('categories', cat('rent', '월세', 'fixed'))
  await repo.put('categories', cat('pay', '급여', 'income'))
})

async function setup() {
  const user = userEvent.setup()
  render(<QuickEntry />)
  await screen.findByRole('option', { name: '월급통장' })
  return user
}
const txs = () => repo.list<Transaction>('transactions')

describe('QuickEntry', () => {
  it('card + 900,000 + 3 months creates transaction and 3 charges', async () => {
    const user = await setup()
    await user.selectOptions(screen.getByLabelText('결제수단/계좌'), 'card')
    await user.type(screen.getByLabelText('금액'), '900000')
    await user.selectOptions(screen.getByLabelText('할부 개월'), '3')
    await user.click(screen.getByRole('button', { name: '저장' }))
    await screen.findByText('저장됨')
    const [t] = await txs()
    const insts = await repo.list<Installment>('installments')
    expect(insts).toHaveLength(1)
    expect(insts[0].charges).toHaveLength(3)
    expect(insts[0].charges.reduce((s, c) => s + c.amount, 0)).toBe(900000)
    expect(insts[0].transactionId).toBe(t.id)
    expect(t.installmentId).toBe(insts[0].id)
  })

  it('card lump sum creates installment with months=1', async () => {
    const user = await setup()
    await user.selectOptions(screen.getByLabelText('결제수단/계좌'), 'card')
    await user.type(screen.getByLabelText('금액'), '12000')
    await user.click(screen.getByRole('button', { name: '저장' }))
    await screen.findByText('저장됨')
    const insts = await repo.list<Installment>('installments')
    expect(insts).toHaveLength(1)
    expect(insts[0].months).toBe(1)
  })

  it('clears and focuses amount after save, keeps account', async () => {
    const user = await setup()
    await user.selectOptions(screen.getByLabelText('결제수단/계좌'), 'sal')
    await user.type(screen.getByLabelText('금액'), '5000')
    await user.type(screen.getByLabelText('메모'), '점심')
    await user.click(screen.getByRole('button', { name: '저장' }))
    await screen.findByText('저장됨')
    const amt = screen.getByLabelText('금액') as HTMLInputElement
    await waitFor(() => expect(amt.value).toBe(''))
    expect(amt).toHaveFocus()
    expect((screen.getByLabelText('메모') as HTMLInputElement).value).toBe('')
    expect((screen.getByLabelText('결제수단/계좌') as HTMLSelectElement).value).toBe('sal')
  })

  it.each(['0', '-1', '1.5', ''])('invalid amount %j saves nothing', async (bad) => {
    const user = await setup()
    await user.selectOptions(screen.getByLabelText('결제수단/계좌'), 'sal')
    if (bad) await user.type(screen.getByLabelText('금액'), bad)
    expect(screen.getByRole('button', { name: '저장' })).toBeDisabled()
    await user.click(screen.getByRole('button', { name: '저장' }))
    expect(await txs()).toHaveLength(0)
  })

  it('warns on duplicate and saves only after confirm', async () => {
    const user = await setup()
    const today = (screen.getByLabelText('날짜') as HTMLInputElement).value
    await repo.put('transactions', {
      ...base, id: 'old', date: today, type: 'expense', amount: 7000, accountId: 'sal', memo: '',
    } as Transaction)
    await user.selectOptions(screen.getByLabelText('결제수단/계좌'), 'sal')
    await user.type(screen.getByLabelText('금액'), '7000')
    await user.click(screen.getByRole('button', { name: '저장' }))
    expect(await screen.findByText(/같은 날짜·금액·계좌의 거래가 이미 있습니다/)).toBeInTheDocument()
    expect(await txs()).toHaveLength(1)
    await user.click(screen.getByRole('button', { name: '저장' }))
    await waitFor(async () => expect(await txs()).toHaveLength(2))
  })

  it('cancel on duplicate saves nothing', async () => {
    const user = await setup()
    const today = (screen.getByLabelText('날짜') as HTMLInputElement).value
    await repo.put('transactions', {
      ...base, id: 'old', date: today, type: 'expense', amount: 7000, accountId: 'sal', memo: '',
    } as Transaction)
    await user.selectOptions(screen.getByLabelText('결제수단/계좌'), 'sal')
    await user.type(screen.getByLabelText('금액'), '7000')
    await user.click(screen.getByRole('button', { name: '저장' }))
    await user.click(await screen.findByRole('button', { name: '취소' }))
    expect(await txs()).toHaveLength(1)
  })

  it('blocks transfer between same account', async () => {
    const user = await setup()
    await user.selectOptions(screen.getByLabelText('유형'), 'transfer')
    await user.selectOptions(screen.getByLabelText('결제수단/계좌'), 'sal')
    await user.selectOptions(screen.getByLabelText('받는 계좌'), 'sal')
    await user.type(screen.getByLabelText('금액'), '1000')
    expect(screen.getByRole('button', { name: '저장' })).toBeDisabled()
    expect(await txs()).toHaveLength(0)
  })

  it('transfer does not affect actualOtherSpend; variable income refunds', async () => {
    const user = await setup()
    const month = (screen.getByLabelText('날짜') as HTMLInputElement).value.slice(0, 7)
    const spend = async () =>
      actualOtherSpend(
        await txs(),
        await repo.list<Account>('accounts'),
        await repo.list<Category>('categories'),
        month,
      )
    await user.selectOptions(screen.getByLabelText('결제수단/계좌'), 'sal')
    await user.type(screen.getByLabelText('금액'), '30000')
    await user.selectOptions(screen.getByLabelText('카테고리'), 'food')
    await user.click(screen.getByRole('button', { name: '저장' }))
    await screen.findByText('저장됨')
    expect(await spend()).toBe(30000)

    await user.selectOptions(screen.getByLabelText('유형'), 'transfer')
    await user.selectOptions(screen.getByLabelText('받는 계좌'), 'sav')
    await user.type(screen.getByLabelText('금액'), '500000')
    await user.click(screen.getByRole('button', { name: '저장' }))
    await waitFor(async () => expect(await txs()).toHaveLength(2))
    expect(await spend()).toBe(30000)

    await repo.put('transactions', {
      ...base, id: 'refund', date: `${month}-01`, type: 'income', amount: 10000, accountId: 'sal',
      categoryId: 'food', memo: '환불',
    } as Transaction)
    expect(await spend()).toBe(20000)
  })

  it('double click saves once', async () => {
    const user = await setup()
    await user.selectOptions(screen.getByLabelText('결제수단/계좌'), 'sal')
    await user.type(screen.getByLabelText('금액'), '4000')
    await user.dblClick(screen.getByRole('button', { name: '저장' }))
    await screen.findByText('저장됨')
    expect(await txs()).toHaveLength(1)
  })

  it('double click on card saves one installment', async () => {
    const user = await setup()
    await user.selectOptions(screen.getByLabelText('결제수단/계좌'), 'card')
    await user.type(screen.getByLabelText('금액'), '4000')
    await user.dblClick(screen.getByRole('button', { name: '저장' }))
    await screen.findByText('저장됨')
    expect(await txs()).toHaveLength(1)
    expect(await repo.list('installments')).toHaveLength(1)
  })

  it('shows error and keeps values when save rejects', async () => {
    const user = await setup()
    const spy = vi.spyOn(repo, 'put').mockRejectedValueOnce(new Error('boom'))
    await user.selectOptions(screen.getByLabelText('결제수단/계좌'), 'sal')
    await user.type(screen.getByLabelText('금액'), '4000')
    await user.click(screen.getByRole('button', { name: '저장' }))
    expect(await screen.findByText('저장하지 못했습니다. 다시 시도해 주세요.')).toBeInTheDocument()
    expect((screen.getByLabelText('금액') as HTMLInputElement).value).toBe('4,000')
    expect(screen.getByRole('button', { name: '저장' })).toBeEnabled()
    expect(await txs()).toHaveLength(0)
    spy.mockRestore()
    await user.click(screen.getByRole('button', { name: '저장' }))
    await screen.findByText('저장됨')
    expect(await txs()).toHaveLength(1)
  })

  it('card without billing days shows error and disables save', async () => {
    await repo.put('accounts', acct({ id: 'bad', name: '미설정카드', kind: 'card' }))
    const user = userEvent.setup()
    render(<QuickEntry />)
    await screen.findByRole('option', { name: '미설정카드' })
    await user.selectOptions(screen.getByLabelText('결제수단/계좌'), 'bad')
    await user.type(screen.getByLabelText('금액'), '4000')
    expect(screen.getByText('카드의 마감일/결제일을 설정에서 입력하세요')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '저장' })).toBeDisabled()
    expect(await txs()).toHaveLength(0)
  })

  it('C1: a refund (income + variable category) is saved and reduces other spend', async () => {
    const user = await setup()
    await user.selectOptions(screen.getByLabelText('유형'), 'income')
    expect(screen.getByRole('option', { name: '급여' })).toBeInTheDocument()
    expect(screen.queryByRole('option', { name: /월세/ })).not.toBeInTheDocument()
    await user.type(screen.getByLabelText('금액'), '10000')
    await user.selectOptions(screen.getByLabelText('결제수단/계좌'), 'sal')
    await user.selectOptions(screen.getByLabelText('카테고리'), screen.getByRole('option', { name: '식비 — 환불(지출 차감)' }))
    await user.click(screen.getByRole('button', { name: '저장' }))
    await screen.findByText('저장됨')
    const [t] = await txs()
    expect(t).toMatchObject({ type: 'income', categoryId: 'food', amount: 10000 })
    const spend = { ...t, id: 'x', type: 'expense' as const, amount: 30000 }
    const accts = await repo.list<Account>('accounts')
    const cats = await repo.list<Category>('categories')
    expect(actualOtherSpend([spend, t], accts, cats, t.date.slice(0, 7))).toBe(20000)
  })
})
