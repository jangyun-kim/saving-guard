import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { repo } from '@/db/repo'
import type { Account, Category, Transaction } from '@/domain/types'
import AmountInput from '@/ui/components/AmountInput'
import {
  cardConfigError,
  categoriesFor,
  categoryOptionLabel,
  hasDuplicate,
  isCardExpense,
  saveEntry,
  todayStr,
  validateEntry,
  type EntryInput,
  type TxType,
} from '@/ui/entry'

const TYPE_LABEL: Record<TxType, string> = { expense: '지출', income: '수입', transfer: '이체' }
const field = 'rounded border border-gray-300 px-3 py-2 text-base'

export function useEntryData() {
  const [accounts, setAccounts] = useState<Account[]>([])
  const [categories, setCategories] = useState<Category[]>([])
  const [memos, setMemos] = useState<string[]>([])
  const reload = useCallback(async () => {
    const [a, c, t] = await Promise.all([
      repo.list<Account>('accounts'),
      repo.list<Category>('categories'),
      repo.list<Transaction>('transactions'),
    ])
    setAccounts(a)
    setCategories(c)
    const recent = [...t].sort((x, y) => y.updatedAt - x.updatedAt).map((x) => x.memo).filter(Boolean)
    setMemos([...new Set(recent)].slice(0, 20))
  }, [])
  useEffect(() => {
    void reload()
  }, [reload])
  return { accounts, categories, memos, reload }
}

interface Props {
  onSaved?: () => void
}

export default function QuickEntry({ onSaved }: Props) {
  const { accounts, categories, memos, reload } = useEntryData()
  const [f, setF] = useState<EntryInput>({
    date: todayStr(), type: 'expense', amount: null, accountId: '', toAccountId: '',
    categoryId: '', memo: '', months: 1,
  })
  const [amountInvalid, setAmountInvalid] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [status, setStatus] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)
  const savingRef = useRef(false)
  const amountRef = useRef<HTMLInputElement>(null)
  const listId = useId()
  const set = (p: Partial<EntryInput>) => {
    setF((cur) => ({ ...cur, ...p }))
    setConfirming(false)
    setStatus(null)
    setSaveError(null)
  }

  const error = validateEntry(f, accounts)
  const cardExpense = isCardExpense(f, accounts)
  const cats = categoriesFor(f.type, categories)

  async function guarded(fn: () => Promise<void>) {
    if (savingRef.current) return
    savingRef.current = true
    setBusy(true)
    setSaveError(null)
    try {
      await fn()
    } catch {
      setSaveError('저장하지 못했습니다. 다시 시도해 주세요.')
      setConfirming(false)
    } finally {
      savingRef.current = false
      setBusy(false)
    }
  }

  async function commit() {
    await saveEntry(f, accounts)
    setF((cur) => ({ ...cur, amount: null, memo: '', months: 1 }))
    setConfirming(false)
    setStatus('저장됨')
    amountRef.current?.focus()
    await reload()
    onSaved?.()
  }

  const trySave = () =>
    guarded(async () => {
      if (error) return
      if (await hasDuplicate(f)) setConfirming(true)
      else await commit()
    })

  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault()
        if (!confirming) void trySave()
      }}
    >
      <div className="flex flex-col gap-1">
        <label htmlFor={`${listId}-type`} className="text-base font-medium">유형</label>
        <select
          id={`${listId}-type`}
          className={field}
          value={f.type}
          onChange={(e) => set({ type: e.target.value as TxType, categoryId: '', months: 1 })}
        >
          {(Object.keys(TYPE_LABEL) as TxType[]).map((t) => (
            <option key={t} value={t}>{TYPE_LABEL[t]}</option>
          ))}
        </select>
        <p className="text-sm text-gray-500">카드 대금 결제는 &apos;이체&apos;(통장→카드)로 입력하세요.</p>
      </div>

      <div className="flex flex-col gap-1">
        <label htmlFor={`${listId}-date`} className="text-base font-medium">날짜</label>
        <input id={`${listId}-date`} type="date" className={field} value={f.date}
          onChange={(e) => set({ date: e.target.value })} />
      </div>

      <AmountInput
        label="금액"
        value={f.amount}
        inputRef={amountRef}
        onChange={(n) => set({ amount: n })}
        onInvalid={setAmountInvalid}
      />

      <div className="flex flex-col gap-1">
        <label htmlFor={`${listId}-acc`} className="text-base font-medium">결제수단/계좌</label>
        <select id={`${listId}-acc`} className={field} value={f.accountId}
          onChange={(e) => set({ accountId: e.target.value, months: 1 })}>
          <option value="">선택</option>
          {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
        </select>
      </div>

      {f.type === 'transfer' && (
        <div className="flex flex-col gap-1">
          <label htmlFor={`${listId}-to`} className="text-base font-medium">받는 계좌</label>
          <select id={`${listId}-to`} className={field} value={f.toAccountId}
            onChange={(e) => set({ toAccountId: e.target.value })}>
            <option value="">선택</option>
            {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
          {f.toAccountId !== '' && f.toAccountId === f.accountId && (
            <p role="alert" className="text-sm text-red-600">보내는 계좌와 받는 계좌가 같을 수 없습니다.</p>
          )}
        </div>
      )}

      {f.type !== 'transfer' && (
        <div className="flex flex-col gap-1">
          <label htmlFor={`${listId}-cat`} className="text-base font-medium">카테고리</label>
          <select id={`${listId}-cat`} className={field} value={f.categoryId}
            onChange={(e) => set({ categoryId: e.target.value })}>
            <option value="">선택 안 함</option>
            {cats.map((c) => <option key={c.id} value={c.id}>{categoryOptionLabel(f.type, c)}</option>)}
          </select>
        </div>
      )}

      {cardExpense && (
        <div className="flex flex-col gap-1">
          <label htmlFor={`${listId}-mon`} className="text-base font-medium">할부 개월</label>
          <select id={`${listId}-mon`} className={field} value={f.months}
            onChange={(e) => set({ months: Number(e.target.value) })}>
            <option value={1}>일시불</option>
            {Array.from({ length: 11 }, (_, i) => i + 2).map((m) => (
              <option key={m} value={m}>{m}개월</option>
            ))}
          </select>
        </div>
      )}

      <div className="flex flex-col gap-1">
        <label htmlFor={`${listId}-memo`} className="text-base font-medium">메모</label>
        <input id={`${listId}-memo`} className={field} list={`${listId}-memos`} autoComplete="off"
          value={f.memo} onChange={(e) => set({ memo: e.target.value })} />
        <datalist id={`${listId}-memos`}>
          {memos.map((m) => <option key={m} value={m} />)}
        </datalist>
      </div>

      {cardConfigError(f, accounts) && (
        <p role="alert" className="text-sm text-red-600">{cardConfigError(f, accounts)}</p>
      )}
      {cardExpense && !cardConfigError(f, accounts) && error && f.amount !== null && !amountInvalid && (
        <p role="alert" className="text-sm text-red-600">{error}</p>
      )}
      {saveError && <p role="alert" className="text-sm text-red-600">{saveError}</p>}

      {confirming ? (
        <div role="alertdialog" className="rounded border border-amber-400 bg-amber-50 p-3">
          <p className="mb-2">같은 날짜·금액·계좌의 거래가 이미 있습니다. 그래도 저장할까요?</p>
          <div className="flex gap-2">
            <button type="button" disabled={busy} onClick={() => void guarded(commit)}
              className="rounded bg-blue-600 px-4 py-2 text-white">저장</button>
            <button type="button" onClick={() => setConfirming(false)}
              className="rounded border border-gray-300 px-4 py-2">취소</button>
          </div>
        </div>
      ) : (
        <button type="submit" disabled={!!error || busy}
          className="rounded bg-blue-600 px-4 py-2 text-white disabled:opacity-50">저장</button>
      )}
      {status && <p role="status" className="text-sm text-green-700">{status}</p>}
    </form>
  )
}
