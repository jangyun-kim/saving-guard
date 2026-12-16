import { useCallback, useEffect, useState } from 'react'
import { repo } from '@/db/repo'
import { Money } from '@/ui/privacy'
import type { Account, Category, Transaction } from '@/domain/types'
import BulkEntry from '@/ui/BulkEntry'
import QuickEntry from '@/ui/QuickEntry'
import { todayStr } from '@/ui/entry'

const ICON = { income: '▲', expense: '▼', transfer: '⇄' } as const

interface Props {
  onOpenCalculator?: () => void
}

export default function TransactionsPage({ onOpenCalculator }: Props) {
  const [mode, setMode] = useState<'quick' | 'bulk'>('quick')
  const [month, setMonth] = useState(todayStr().slice(0, 7))
  const [txs, setTxs] = useState<Transaction[]>([])
  const [accounts, setAccounts] = useState<Account[]>([])
  const [cats, setCats] = useState<Category[]>([])

  const refresh = useCallback(async () => {
    const [t, a, c] = await Promise.all([
      repo.list<Transaction>('transactions'),
      repo.list<Account>('accounts', { includeDeleted: true }),
      repo.list<Category>('categories', { includeDeleted: true }),
    ])
    setTxs(t)
    setAccounts(a)
    setCats(c)
  }, [])
  useEffect(() => {
    void refresh()
  }, [refresh])

  async function remove(t: Transaction) {
    await repo.removePurchase(t)
    await refresh()
  }

  const accName = (id?: string) => accounts.find((a) => a.id === id)?.name ?? ''
  const catName = (id?: string) => cats.find((c) => c.id === id)?.name ?? ''
  const list = txs
    .filter((t) => t.date.slice(0, 7) === month)
    .sort((a, b) => (a.date === b.date ? b.updatedAt - a.updatedAt : a.date < b.date ? 1 : -1))

  const tab = (m: 'quick' | 'bulk', label: string) => (
    <button type="button" aria-pressed={mode === m} onClick={() => setMode(m)}
      className={`rounded px-3 py-2 ${mode === m ? 'bg-blue-600 text-white' : 'border border-gray-300'}`}>
      {label}
    </button>
  )

  return (
    <section className="flex flex-col gap-4">
      <h2 className="text-xl font-bold">거래</h2>
      {onOpenCalculator && (
        <button type="button" onClick={onOpenCalculator}
          className="self-start rounded bg-blue-600 px-4 py-2 text-white">큰 지출 계산</button>
      )}
      <div className="flex gap-2">{tab('quick', '빠른 입력')}{tab('bulk', '일괄 입력')}</div>
      {mode === 'quick' ? (
        <QuickEntry onSaved={() => void refresh()} />
      ) : (
        <BulkEntry onSaved={() => void refresh()} />
      )}
      <div className="flex items-center gap-2">
        <label htmlFor="tx-month" className="font-medium">월</label>
        <input id="tx-month" type="month" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)}
          className="rounded border border-gray-300 px-2 py-2" />
      </div>
      <ul className="flex flex-col divide-y divide-gray-200">
        {list.map((t) => (
          <li key={t.id} className="flex items-center justify-between gap-2 py-2">
            <div className="min-w-0">
              <p className="text-sm text-gray-500">
                {t.date} · {accName(t.accountId)}
                {t.type === 'transfer' ? ` → ${accName(t.toAccountId)}` : catName(t.categoryId) && ` · ${catName(t.categoryId)}`}
              </p>
              {t.memo && <p className="truncate">{t.memo}</p>}
            </div>
            <div className="flex items-center gap-2">
              <span>{ICON[t.type]} <Money value={t.amount} /></span>
              <button type="button" aria-label={`삭제 ${t.date} ${t.memo}`} onClick={() => void remove(t)}
                className="rounded border border-gray-300 px-2 py-1 text-sm">삭제</button>
            </div>
          </li>
        ))}
        {list.length === 0 && <li className="py-2 text-gray-500">이 달의 거래가 없습니다.</li>}
      </ul>
    </section>
  )
}
