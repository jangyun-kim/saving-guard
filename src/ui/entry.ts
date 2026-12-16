import { repo } from '@/db/repo'
import { newId } from '@/domain/ids'
import { installmentCharges } from '@/domain/installments'
import { findDuplicate } from '@/domain/dedupe'
import type { Account, Category, Installment, Transaction } from '@/domain/types'
import { isValidDate } from '@/domain/dates'

export { isValidDate }

export type TxType = Transaction['type']

export interface EntryInput {
  date: string
  type: TxType
  amount: number | null
  accountId: string
  toAccountId: string
  categoryId: string
  memo: string
  months: number // card expense installment months; 1 = 일시불
}

export function todayStr(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

export function categoriesFor(type: TxType, cats: Category[]): Category[] {
  const live = cats.filter((c) => !c.deleted)
  if (type === 'expense') return live.filter((c) => c.kind === 'fixed' || c.kind === 'variable')
  // refunds: income may pick a variable category (netted against that spending)
  if (type === 'income') return live.filter((c) => c.kind === 'income' || c.kind === 'variable')
  return []
}

export const REFUND_LABEL = '환불(지출 차감)'

export function categoryOptionLabel(type: TxType, c: Category): string {
  return type === 'income' && c.kind === 'variable' ? `${c.name} — ${REFUND_LABEL}` : c.name
}

export function isCardExpense(i: EntryInput, accounts: Account[]): boolean {
  return i.type === 'expense' && accounts.find((a) => a.id === i.accountId)?.kind === 'card'
}

export const CARD_DAYS_ERROR = '카드의 마감일/결제일을 설정에서 입력하세요'

/** Error for a card expense on a card lacking billing days, else null. */
export function cardConfigError(i: EntryInput, accounts: Account[]): string | null {
  if (!isCardExpense(i, accounts)) return null
  const card = accounts.find((a) => a.id === i.accountId)
  return card?.closingDay && card.paymentDay ? null : CARD_DAYS_ERROR
}

export const DATE_ERROR = '날짜를 확인하세요'

/** Returns an error message, or null when the entry can be saved. */
export function validateEntry(i: EntryInput, accounts: Account[]): string | null {
  const cfg = cardConfigError(i, accounts)
  if (cfg) return cfg
  if (!isValidDate(i.date)) return DATE_ERROR
  if (i.amount === null || !Number.isInteger(i.amount) || i.amount <= 0) return '금액을 확인해 주세요.'
  if (!i.accountId) return '결제수단/계좌를 선택해 주세요.'
  if (i.type === 'transfer') {
    if (!i.toAccountId) return '받는 계좌를 선택해 주세요.'
    if (i.toAccountId === i.accountId) return '보내는 계좌와 받는 계좌가 같을 수 없습니다.'
  }
  if (isCardExpense(i, accounts)) {
    if (!Number.isInteger(i.months) || i.months < 1) return '할부 개월을 확인해 주세요.'
    if (i.amount < i.months) return '금액은 할부 개월 수 이상이어야 합니다.'
  }
  return null
}

export async function hasDuplicate(i: EntryInput): Promise<boolean> {
  const existing = await repo.list<Transaction>('transactions')
  return findDuplicate(existing, { date: i.date, amount: i.amount ?? 0, accountId: i.accountId }) !== null
}

/** Pure: the exact records saveEntry writes (also used by the calculator's what-if). */
export function buildEntry(
  i: EntryInput,
  accounts: Account[],
  now = Date.now(),
): { tx: Transaction; installment?: Installment } {
  const err = validateEntry(i, accounts)
  if (err || i.amount === null) throw new Error(err ?? 'invalid')
  const tx: Transaction = {
    id: newId(),
    updatedAt: now,
    deleted: false,
    date: i.date,
    type: i.type,
    amount: i.amount,
    accountId: i.accountId,
    memo: i.memo.trim(),
  }
  if (i.type === 'transfer') tx.toAccountId = i.toAccountId
  else if (i.categoryId) tx.categoryId = i.categoryId
  if (!isCardExpense(i, accounts)) return { tx }
  const card = accounts.find((a) => a.id === i.accountId)!
  const installment: Installment = {
    id: newId(),
    updatedAt: now,
    deleted: false,
    accountId: card.id,
    transactionId: tx.id,
    total: i.amount,
    months: i.months,
    charges: installmentCharges({
      total: i.amount,
      months: i.months,
      useDate: i.date,
      card: { closingDay: card.closingDay!, paymentDay: card.paymentDay! },
    }),
  }
  tx.installmentId = installment.id
  return { tx, installment }
}

export async function saveEntry(i: EntryInput, accounts: Account[]): Promise<void> {
  const { tx, installment } = buildEntry(i, accounts)
  if (installment) await repo.addPurchase(tx, installment)
  else await repo.put('transactions', tx)
}
