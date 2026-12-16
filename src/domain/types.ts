export interface Base {
  id: string
  updatedAt: number
  deleted: boolean
  isSample?: boolean
}

export interface Account extends Base {
  name: string
  kind: 'checking' | 'card' | 'investment' | 'cash'
  bucket?: 'salary' | 'fixed' | 'date'
  openingBalance: number
  closingDay?: number
  paymentDay?: number
}

export interface Category extends Base {
  name: string
  kind: 'fixed' | 'variable' | 'income'
}

export interface Transaction extends Base {
  date: string // YYYY-MM-DD
  type: 'income' | 'expense' | 'transfer'
  amount: number
  accountId: string
  toAccountId?: string
  categoryId?: string
  memo: string
  installmentId?: string
}

export interface Installment extends Base {
  accountId: string
  transactionId?: string
  total: number
  months: number
  charges: { month: string; amount: number }[] // month: YYYY-MM
}

export interface Settings extends Base {
  monthlyIncome: number | null
  payday: number | null
  fixedCosts: number | null
  dateBudget: number | null
  otherBudget: number | null
  monthlySavingsTarget: number | null
  recoveryMonths: 3 | 6 | 12
}

export interface Goal extends Base {
  name: string
  targetAmount: number | null
  targetDate: string | null
  startDate: string | null
}

export interface Holding extends Base {
  name: string
  accountId?: string
  valuation: number
}
