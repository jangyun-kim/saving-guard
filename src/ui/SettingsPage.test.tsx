import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { db } from '@/db/db'
import type { Account, Category, Goal, Holding } from '@/domain/types'
import { LAST_SYNC_KEY } from '@/sync/syncService'
import { repo } from '@/db/repo'
import SettingsPage from '@/ui/SettingsPage'

beforeEach(async () => {
  await Promise.all(
    [db.accounts, db.categories, db.transactions, db.installments, db.goals, db.holdings, db.settings].map((t) =>
      t.clear(),
    ),
  )
  localStorage.removeItem(LAST_SYNC_KEY)
})
afterEach(() => localStorage.removeItem(LAST_SYNC_KEY))

async function renderPage() {
  render(<SettingsPage />)
  await screen.findByLabelText('월급(세후)')
}

describe('SettingsPage', () => {
  it('starts with empty fields and no digit placeholders', async () => {
    await renderPage()
    for (const l of ['월급(세후)', '급여일', '고정비 합계', '데이트 예산', '기타 지출 월 예산', '월 목표 저축액', '목표 금액']) {
      const el = screen.getByLabelText(l) as HTMLInputElement
      expect(el.value).toBe('')
      expect(el.placeholder).not.toMatch(/\d/)
    }
    expect((screen.getByLabelText('복구 기간') as HTMLSelectElement).value).toBe('6')
  })

  it('saves monthly income', async () => {
    const user = userEvent.setup()
    await renderPage()
    await user.type(screen.getByLabelText('월급(세후)'), '3,000,000')
    await user.click(screen.getByRole('button', { name: '저장' }))
    expect(await screen.findByText('저장되었습니다')).toBeInTheDocument()
    expect((await repo.getSettings()).monthlyIncome).toBe(3000000)
  })

  it.each(['abc', '0', '-1'])('rejects invalid amount %s', async (bad) => {
    const user = userEvent.setup()
    await renderPage()
    await user.type(screen.getByLabelText('월급(세후)'), bad)
    expect(screen.getByRole('alert')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '저장' }))
    expect(screen.queryByText('저장되었습니다')).not.toBeInTheDocument()
    expect((await repo.getSettings()).monthlyIncome).toBeNull()
  })

  it('rejects card days outside 1-31', async () => {
    const user = userEvent.setup()
    await renderPage()
    await user.type(screen.getByLabelText('계좌 이름'), '카드')
    await user.selectOptions(screen.getByLabelText('계좌 종류'), 'card')
    await user.type(screen.getByLabelText('카드 마감일'), '32')
    await user.type(screen.getByLabelText('카드 결제일'), '0')
    await user.click(screen.getByRole('button', { name: '계좌 추가' }))
    expect(await repo.list('accounts')).toHaveLength(0)
    expect(screen.getAllByRole('alert').length).toBeGreaterThan(0)
  })

  it('adds and deletes a card account', async () => {
    const user = userEvent.setup()
    await renderPage()
    await user.type(screen.getByLabelText('계좌 이름'), '카드')
    await user.selectOptions(screen.getByLabelText('계좌 종류'), 'card')
    await user.type(screen.getByLabelText('카드 마감일'), '15')
    await user.type(screen.getByLabelText('카드 결제일'), '25')
    await user.click(screen.getByRole('button', { name: '계좌 추가' }))
    await waitFor(async () => expect(await repo.list('accounts')).toHaveLength(1))
    const [a] = await repo.list<Account>('accounts')
    expect(a.closingDay).toBe(15)
    expect(a.paymentDay).toBe(25)
    await user.click(await screen.findByRole('button', { name: '카드 삭제' }))
    await waitFor(async () => expect(await repo.list('accounts')).toHaveLength(0))
  })

  it('sample on/off and user-data error', async () => {
    const user = userEvent.setup()
    await renderPage()
    await user.click(screen.getByRole('button', { name: '샘플 데이터 켜기' }))
    // F1: the message appears only after the page reload finished (onChanged is awaited)
    await screen.findByText('샘플 데이터를 켰습니다.')
    expect((screen.getByLabelText('월급(세후)') as HTMLInputElement).value).toBe('3,000,000')
    await user.click(screen.getByRole('button', { name: '샘플 데이터 끄기' }))
    await screen.findByText('샘플 데이터를 껐습니다.')
    expect((screen.getByLabelText('월급(세후)') as HTMLInputElement).value).toBe('')
    expect((await repo.getSettings()).monthlyIncome).toBeNull()
    await user.type(screen.getByLabelText('월급(세후)'), '3000000')
    await user.click(screen.getByRole('button', { name: '저장' }))
    await screen.findByText('저장되었습니다')
    await user.click(screen.getByRole('button', { name: '샘플 데이터 켜기' }))
    expect(await screen.findByText(/기존 데이터가 있어/)).toBeInTheDocument()
  })
})

describe('SettingsPage regressions', () => {
  it('keeps unsaved edits after adding an account', async () => {
    const user = userEvent.setup()
    await renderPage()
    await user.type(screen.getByLabelText('월급(세후)'), '3000000')
    await user.type(screen.getByLabelText('계좌 이름'), '생활비')
    await user.click(screen.getByRole('button', { name: '계좌 추가' }))
    await screen.findByRole('button', { name: '생활비 삭제' })
    expect((screen.getByLabelText('월급(세후)') as HTMLInputElement).value).toBe('3,000,000')
  })

  it('does not add an account with an invalid opening balance', async () => {
    const user = userEvent.setup()
    await renderPage()
    await user.type(screen.getByLabelText('계좌 이름'), '생활비')
    await user.type(screen.getByLabelText('시작 잔액'), 'abc')
    await user.click(screen.getByRole('button', { name: '계좌 추가' }))
    expect(await repo.list('accounts')).toHaveLength(0)
    expect(screen.getByText('시작 잔액이 올바르지 않습니다.')).toBeInTheDocument()
  })

  it('does not add a holding with an invalid valuation', async () => {
    const user = userEvent.setup()
    await renderPage()
    await user.type(screen.getByLabelText('자산 이름'), 'ETF')
    await user.type(screen.getByLabelText('평가금액'), '-1')
    await user.click(screen.getByRole('button', { name: '자산 추가' }))
    expect(await repo.list('holdings')).toHaveLength(0)
    expect(screen.getByText('평가금액이 올바르지 않습니다.')).toBeInTheDocument()
  })
})

describe('SettingsPage fix wave', () => {
  it('I4a: sample cannot be enabled on a device that has synced', async () => {
    localStorage.setItem(LAST_SYNC_KEY, String(Date.now()))
    const user = userEvent.setup()
    await renderPage()
    await user.click(screen.getByRole('button', { name: '샘플 데이터 켜기' }))
    expect(await screen.findByText('동기화한 기기에서는 샘플을 켤 수 없습니다')).toBeInTheDocument()
    expect(await repo.list('accounts')).toHaveLength(0)
  })

  it('I4c: saving settings while sample is on clears the sample flag, so disabling keeps the edits', async () => {
    const user = userEvent.setup()
    await renderPage()
    await user.click(screen.getByRole('button', { name: '샘플 데이터 켜기' }))
    await screen.findByText('샘플 데이터를 켰습니다.')
    const income = screen.getByLabelText('월급(세후)')
    await user.clear(income)
    await user.type(income, '3000000')
    await user.click(screen.getByRole('button', { name: '저장' }))
    await screen.findByText('저장되었습니다')
    expect((await repo.getSettings()).isSample).toBeUndefined()
    await user.click(screen.getByRole('button', { name: '샘플 데이터 끄기' }))
    await screen.findByText('샘플 데이터를 껐습니다.')
    expect((await repo.getSettings()).monthlyIncome).toBe(3000000)
  })

  it('Z1: fixed costs / date budget / other budget accept 0; salary does not', async () => {
    const user = userEvent.setup()
    await renderPage()
    await user.type(screen.getByLabelText('월급(세후)'), '2000000')
    for (const l of ['고정비 합계', '데이트 예산', '기타 지출 월 예산']) await user.type(screen.getByLabelText(l), '0')
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '저장' }))
    await screen.findByText('저장되었습니다')
    const s = await repo.getSettings()
    expect([s.fixedCosts, s.dateBudget, s.otherBudget]).toEqual([0, 0, 0])
    expect(s.monthlyIncome).toBe(2000000)
  })

  it('Z1: opening balance and holding valuation accept 0', async () => {
    const user = userEvent.setup()
    await renderPage()
    await user.type(screen.getByLabelText('계좌 이름'), '빈통장')
    await user.type(screen.getByLabelText('시작 잔액'), '0')
    await user.click(screen.getByRole('button', { name: '계좌 추가' }))
    await screen.findByRole('button', { name: '빈통장 삭제' })
    await user.type(screen.getByLabelText('자산 이름'), '빈자산')
    await user.type(screen.getByLabelText('평가금액'), '0')
    await user.click(screen.getByRole('button', { name: '자산 추가' }))
    await waitFor(async () => expect(await repo.list<Holding>('holdings')).toHaveLength(1))
    expect((await repo.list<Holding>('holdings'))[0].valuation).toBe(0)
    expect((await repo.list<Account>('accounts'))[0].openingBalance).toBe(0)
  })

  it('Z2: blank goal fields do not delete the stored goal; 목표 삭제 needs confirmation', async () => {
    await repo.put<Goal>('goals', { id: 'g1', updatedAt: 1, deleted: false, name: '집', targetAmount: 1000, targetDate: null, startDate: null })
    const user = userEvent.setup()
    await renderPage()
    expect((screen.getByLabelText('목표 이름') as HTMLInputElement).value).toBe('집')
    await user.clear(screen.getByLabelText('목표 이름'))
    await user.clear(screen.getByLabelText('목표 금액'))
    await user.click(screen.getByRole('button', { name: '저장' }))
    expect(await screen.findByText(/목표를 지우려면/)).toBeInTheDocument()
    expect(await repo.list('goals')).toHaveLength(1)
    await user.click(screen.getByRole('button', { name: '목표 삭제' }))
    await user.click(screen.getByRole('button', { name: '취소' }))
    expect(await repo.list('goals')).toHaveLength(1)
    await user.click(screen.getByRole('button', { name: '목표 삭제' }))
    await user.click(screen.getByRole('button', { name: '삭제 확인' }))
    await waitFor(async () => expect(await repo.list('goals')).toHaveLength(0))
    const all = await repo.list<Goal>('goals', { includeDeleted: true })
    expect(all[0].deleted).toBe(true) // soft delete
  })
})

describe('CategoriesSection (C1)', () => {
  it('adds, renames and soft-deletes categories', async () => {
    const user = userEvent.setup()
    await renderPage()
    await user.type(screen.getByLabelText('분류 이름'), '교통')
    await user.selectOptions(screen.getByLabelText('분류 종류'), 'fixed')
    await user.click(screen.getByRole('button', { name: '분류 추가' }))
    await screen.findByRole('button', { name: '교통 삭제' })
    const [c] = await repo.list<Category>('categories')
    expect(c).toMatchObject({ name: '교통', kind: 'fixed' })
    expect(c.isSample).toBeUndefined()

    await user.click(screen.getByRole('button', { name: '교통 이름 바꾸기' }))
    const edit = screen.getByLabelText('교통 새 이름')
    await user.clear(edit)
    await user.type(edit, '대중교통')
    await user.click(screen.getByRole('button', { name: '이름 저장' }))
    await screen.findByRole('button', { name: '대중교통 삭제' })
    expect((await repo.list<Category>('categories'))[0].name).toBe('대중교통')

    await user.click(screen.getByRole('button', { name: '대중교통 삭제' }))
    await waitFor(async () => expect(await repo.list('categories')).toHaveLength(0))
    expect((await repo.list<Category>('categories', { includeDeleted: true }))[0].deleted).toBe(true)
  })

  it('rejects an empty name', async () => {
    const user = userEvent.setup()
    await renderPage()
    await user.click(screen.getByRole('button', { name: '분류 추가' }))
    expect(await screen.findByText('분류 이름을 입력해 주세요.')).toBeInTheDocument()
    expect(await repo.list('categories')).toHaveLength(0)
  })

  it('기본 분류 추가 adds neutral names once, never automatically', async () => {
    const user = userEvent.setup()
    await renderPage()
    expect(await repo.list('categories')).toHaveLength(0) // nothing seeded on load
    await user.click(screen.getByRole('button', { name: '기본 분류 추가' }))
    await screen.findByText(/기본 분류 \d+개를 추가했습니다/)
    const n = (await repo.list<Category>('categories')).length
    const kinds = new Set((await repo.list<Category>('categories')).map((c) => c.kind))
    expect(kinds).toEqual(new Set(['fixed', 'variable', 'income']))
    await user.click(screen.getByRole('button', { name: '기본 분류 추가' }))
    await screen.findByText(/이미 모두 있습니다/)
    expect(await repo.list('categories')).toHaveLength(n)
  })
})
