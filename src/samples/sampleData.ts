import { newId } from '../domain/ids'
import { installmentCharges } from '../domain/installments'
import type {
  Account, Category, Goal, Holding, Installment, Settings, Transaction,
} from '../domain/types'

export interface SampleBundle {
  settings: Settings
  goal: Goal
  accounts: Account[]
  categories: Category[]
  transactions: Transaction[]
  installments: Installment[]
  holdings: Holding[]
}

const pad = (n: number) => String(n).padStart(2, '0')

// Sample values are the ONLY place the example persona's numbers may live.
export function buildSample(today: Date = new Date()): SampleBundle {
  const base = { updatedAt: Date.now(), deleted: false, isSample: true as const }

  const settings: Settings = {
    ...base,
    id: 'settings',
    monthlyIncome: 3000000,
    payday: 25,
    fixedCosts: 900000,
    dateBudget: 300000,
    otherBudget: 150000,
    monthlySavingsTarget: 1200000,
    recoveryMonths: 6,
  }

  const goal: Goal = {
    ...base,
    id: newId(),
    name: '내 집 마련 종잣돈',
    targetAmount: 50000000,
    targetDate: `${today.getFullYear() + 5}-${pad(today.getMonth() + 1)}-${pad(Math.min(today.getDate(), 28))}`,
    startDate: `${today.getFullYear()}-${pad(today.getMonth() + 1)}-01`,
  }

  const mkAcc = (a: Omit<Account, 'id' | 'updatedAt' | 'deleted' | 'isSample'>): Account => ({
    ...base, id: newId(), ...a,
  })
  const salary = mkAcc({ name: '월급통장', kind: 'checking', bucket: 'salary', openingBalance: 1000000 })
  const fixed = mkAcc({ name: '고정지출통장', kind: 'checking', bucket: 'fixed', openingBalance: 0 })
  const date = mkAcc({ name: '데이트통장', kind: 'checking', bucket: 'date', openingBalance: 0 })
  const card = mkAcc({ name: '신용카드', kind: 'card', openingBalance: 0, closingDay: 15, paymentDay: 25 })
  const invest = mkAcc({ name: '증권계좌', kind: 'investment', openingBalance: 0 })
  const accounts = [salary, fixed, date, card, invest]

  const mkCat = (name: string, kind: Category['kind']): Category => ({ ...base, id: newId(), name, kind })
  const cIncome = mkCat('급여', 'income')
  const cRent = mkCat('월세/관리비', 'fixed')
  const cPhone = mkCat('통신/구독', 'fixed')
  const cFood = mkCat('식비', 'variable')
  const cDate = mkCat('데이트', 'variable')
  const categories = [cIncome, cRent, cPhone, cFood, cDate]

  const transactions: Transaction[] = []
  const installments: Installment[] = []
  const tx = (
    y: number, m: number, d: number, type: Transaction['type'], amount: number,
    accountId: string, categoryId: string | undefined, memo: string, extra: Partial<Transaction> = {},
  ): Transaction => {
    const t: Transaction = {
      ...base, id: newId(), date: `${y}-${pad(m)}-${pad(d)}`, type, amount, accountId, categoryId, memo, ...extra,
    }
    transactions.push(t)
    return t
  }

  // Same shape saveEntry writes: a linked installment whose charges follow the card's billing rule.
  const cardPurchase = (t: Transaction, months: number) => {
    const inst: Installment = {
      ...base, id: newId(), accountId: card.id, transactionId: t.id, total: t.amount, months,
      charges: installmentCharges({
        total: t.amount, months, useDate: t.date,
        card: { closingDay: card.closingDay!, paymentDay: card.paymentDay! },
      }),
    }
    t.installmentId = inst.id
    installments.push(inst)
  }

  for (let back = 2; back >= 0; back--) {
    const dt = new Date(today.getFullYear(), today.getMonth() - back, 1)
    const y = dt.getFullYear()
    const m = dt.getMonth() + 1
    tx(y, m, 25, 'income', 3000000, salary.id, cIncome.id, '월급')
    tx(y, m, 26, 'transfer', 900000, salary.id, undefined, '고정지출 이체', { toAccountId: fixed.id })
    tx(y, m, 26, 'transfer', 300000, salary.id, undefined, '데이트 이체', { toAccountId: date.id })
    tx(y, m, 27, 'transfer', 1200000, salary.id, undefined, '저축/투자', { toAccountId: invest.id })
    tx(y, m, 1, 'expense', 700000, fixed.id, cRent.id, '월세')
    tx(y, m, 5, 'expense', 200000, fixed.id, cPhone.id, '통신/구독')
    cardPurchase(tx(y, m, 8, 'expense', 45000, card.id, cFood.id, '장보기'), 1) // 일시불
    tx(y, m, 12, 'expense', 82000, date.id, cDate.id, '데이트 식사')
    if (back === 1) {
      // 3-month installment purchase on the card
      cardPurchase(tx(y, m, 10, 'expense', 600000, card.id, cFood.id, '가전 할부(3개월)'), 3)
    }
  }

  const holdings: Holding[] = [
    { ...base, id: newId(), name: '국내 ETF', accountId: invest.id, valuation: 2400000 },
    { ...base, id: newId(), name: '미국 ETF', accountId: invest.id, valuation: 1600000 },
  ]

  return { settings, goal, accounts, categories, transactions, installments, holdings }
}
