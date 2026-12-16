import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'
import { db } from '@/db/db'
import { repo } from '@/db/repo'
import type { Account, Category, Transaction } from '@/domain/types'
import BulkEntry from '@/ui/BulkEntry'

const base = { updatedAt: 0, deleted: false }
const acct = (o: Partial<Account>): Account => ({
  ...base, id: 'a', name: 'A', kind: 'checking', openingBalance: 0, ...o,
})

beforeEach(async () => {
  await Promise.all(
    [db.accounts, db.categories, db.transactions, db.installments, db.settings].map((t) => t.clear()),
  )
  await repo.put('accounts', acct({ id: 'sal', name: '월급통장' }))
  await repo.put('accounts', acct({ id: 'bad', name: '미설정카드', kind: 'card' }))
})

const txs = () => repo.list<Transaction>('transactions')

async function setup() {
  const user = userEvent.setup()
  render(<BulkEntry />)
  await screen.findAllByRole('option', { name: '월급통장' })
  return user
}
const rows = () => screen.getAllByRole('listitem')

describe('BulkEntry', () => {
  it('Enter in last field saves once, locks row, adds prefilled row', async () => {
    const user = await setup()
    const row = within(rows()[0])
    await user.selectOptions(row.getByLabelText('결제수단/계좌'), 'sal')
    await user.type(row.getByLabelText('금액'), '3000')
    const date = (row.getByLabelText('날짜') as HTMLInputElement).value
    await user.type(row.getByLabelText('메모'), '커피{Enter}')
    await within(rows()[0]).findByText('저장됨')
    expect(await txs()).toHaveLength(1)
    expect(rows()).toHaveLength(2)
    const next = within(rows()[1])
    expect((next.getByLabelText('결제수단/계좌') as HTMLSelectElement).value).toBe('sal')
    expect((next.getByLabelText('날짜') as HTMLInputElement).value).toBe(date)
    expect((within(rows()[0]).getByLabelText('메모') as HTMLInputElement)).toBeDisabled()
  })

  it('repeated Enter / double click does not double save', async () => {
    const user = await setup()
    const row = within(rows()[0])
    await user.selectOptions(row.getByLabelText('결제수단/계좌'), 'sal')
    await user.type(row.getByLabelText('금액'), '3000')
    const memo = row.getByLabelText('메모')
    fireEvent.keyDown(memo, { key: 'Enter' })
    fireEvent.keyDown(memo, { key: 'Enter' })
    await within(rows()[0]).findByText('저장됨')
    await user.dblClick(within(rows()[0]).getByRole('button', { name: '저장' }))
    expect(await txs()).toHaveLength(1)
    expect(rows()).toHaveLength(2)
  })

  it('invalid amount shows error and saves nothing', async () => {
    const user = await setup()
    const row = within(rows()[0])
    await user.selectOptions(row.getByLabelText('결제수단/계좌'), 'sal')
    await user.type(row.getByLabelText('금액'), '-1')
    expect(row.getByRole('alert')).toBeInTheDocument()
    expect(row.getByRole('button', { name: '저장' })).toBeDisabled()
    await user.type(row.getByLabelText('메모'), '{Enter}')
    expect(await txs()).toHaveLength(0)
  })

  it('card without billing days shows error and saves nothing', async () => {
    const user = await setup()
    const row = within(rows()[0])
    await user.selectOptions(row.getByLabelText('결제수단/계좌'), 'bad')
    await user.type(row.getByLabelText('금액'), '3000')
    expect(row.getByText('카드의 마감일/결제일을 설정에서 입력하세요')).toBeInTheDocument()
    expect(row.getByRole('button', { name: '저장' })).toBeDisabled()
    await user.type(row.getByLabelText('메모'), '{Enter}')
    expect(await txs()).toHaveLength(0)
  })

  it('Z3: shows why the row cannot be saved', async () => {
    const user = await setup()
    const row = within(rows()[0])
    expect(row.queryByRole('alert')).not.toBeInTheDocument() // untouched row: no noise
    await user.type(row.getByLabelText('금액'), '3000')
    expect(row.getByRole('alert')).toHaveTextContent('결제수단/계좌를 선택해 주세요.')
    await user.selectOptions(row.getByLabelText('결제수단/계좌'), 'sal')
    expect(row.queryByRole('alert')).not.toBeInTheDocument()
    await user.selectOptions(row.getByLabelText('유형'), 'transfer')
    expect(row.getByRole('alert')).toHaveTextContent('받는 계좌를 선택해 주세요.')
    expect(row.getByRole('button', { name: '저장' })).toBeDisabled()
  })

  it('C1: income rows offer variable categories as refunds', async () => {
    await repo.put('categories', { ...base, id: 'food', name: '식비', kind: 'variable' } as Category)
    const user = await setup()
    const row = within(rows()[0])
    await user.selectOptions(row.getByLabelText('유형'), 'income')
    expect(await row.findByRole('option', { name: '식비 — 환불(지출 차감)' })).toBeInTheDocument()
  })
})
