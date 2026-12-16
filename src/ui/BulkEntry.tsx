import { useRef, useState } from 'react'
import AmountInput from '@/ui/components/AmountInput'
import { useEntryData } from '@/ui/QuickEntry'
import {
  cardConfigError,
  categoriesFor,
  categoryOptionLabel,
  hasDuplicate,
  saveEntry,
  todayStr,
  validateEntry,
  type EntryInput,
  type TxType,
} from '@/ui/entry'
import type { Account, Category } from '@/domain/types'

const field = 'rounded border border-gray-300 px-2 py-2 text-base'
const TYPES: [TxType, string][] = [['expense', '지출'], ['income', '수입'], ['transfer', '이체']]

interface RowProps {
  initial: EntryInput
  accounts: Account[]
  categories: Category[]
  onSaved: (saved: EntryInput) => void
  isLast: boolean
}

function Row({ initial, accounts, categories, onSaved, isLast }: RowProps) {
  const [f, setF] = useState<EntryInput>(initial)
  const [locked, setLocked] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [dirty, setDirty] = useState(false)
  const [amountInvalid, setAmountInvalid] = useState(false)
  const savingRef = useRef(false)
  const set = (p: Partial<EntryInput>) => {
    setDirty(true)
    setF((c) => ({ ...c, ...p }))
    setConfirming(false)
    setSaveError(null)
  }
  const error = validateEntry(f, accounts)
  const cfgError = cardConfigError(f, accounts)
  const sameAccount = f.type === 'transfer' && f.toAccountId !== '' && f.toAccountId === f.accountId
  // Z3: say why 저장 is disabled (card-days / same-account / bad amount already have their own alerts)
  const reason = dirty && !locked && error && error !== cfgError && !sameAccount && !amountInvalid ? error : null

  async function guarded(fn: () => Promise<void>) {
    if (savingRef.current || locked) return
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
    await saveEntry(f, accounts) // card expenses are saved as 일시불 (months=1)
    setLocked(true)
    setConfirming(false)
    onSaved(f)
  }
  const trySave = () =>
    guarded(async () => {
      if (error) return
      if (await hasDuplicate(f)) setConfirming(true)
      else await commit()
    })

  return (
    <li className="rounded border border-gray-200 p-2">
      <fieldset disabled={locked} className="grid grid-cols-2 gap-2 md:grid-cols-7">
        <input aria-label="날짜" type="date" className={field} value={f.date}
          onChange={(e) => set({ date: e.target.value })} />
        <select aria-label="유형" className={field} value={f.type}
          onChange={(e) => set({ type: e.target.value as TxType, categoryId: '' })}>
          {TYPES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
        <select aria-label="결제수단/계좌" className={field} value={f.accountId}
          onChange={(e) => set({ accountId: e.target.value })}>
          <option value="">선택</option>
          {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
        </select>
        <AmountInput label="금액" value={f.amount} onChange={(n) => set({ amount: n })} onInvalid={setAmountInvalid} />
        {f.type === 'transfer' ? (
          <select aria-label="받는 계좌" className={field} value={f.toAccountId}
            onChange={(e) => set({ toAccountId: e.target.value })}>
            <option value="">받는 계좌</option>
            {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
        ) : (
          <select aria-label="카테고리" className={field} value={f.categoryId}
            onChange={(e) => set({ categoryId: e.target.value })}>
            <option value="">카테고리 없음</option>
            {categoriesFor(f.type, categories).map((c) => <option key={c.id} value={c.id}>{categoryOptionLabel(f.type, c)}</option>)}
          </select>
        )}
        <input aria-label="메모" className={field} list="bulk-memos" autoComplete="off" value={f.memo}
          onChange={(e) => set({ memo: e.target.value })}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && isLast) {
              e.preventDefault()
              void trySave()
            }
          }} />
        {!confirming && (
          <button type="button" disabled={locked || !!error || busy} onClick={() => void trySave()}
            className="rounded bg-blue-600 px-3 py-2 text-white disabled:opacity-50">저장</button>
        )}
      </fieldset>
      {confirming && (
        <div role="alertdialog" className="mt-2 rounded border border-amber-400 bg-amber-50 p-2">
          <p className="mb-2">같은 날짜·금액·계좌의 거래가 이미 있습니다. 그래도 저장할까요?</p>
          <div className="flex gap-2">
            <button type="button" disabled={busy} onClick={() => void guarded(commit)}
              className="rounded bg-blue-600 px-3 py-1 text-white">저장</button>
            <button type="button" onClick={() => setConfirming(false)}
              className="rounded border border-gray-300 px-3 py-1">취소</button>
          </div>
        </div>
      )}
      {cfgError && (
        <p role="alert" className="mt-1 text-sm text-red-600">{cfgError}</p>
      )}
      {reason && <p role="alert" className="mt-1 text-sm text-red-600">{reason}</p>}
      {sameAccount && (
        <p role="alert" className="mt-1 text-sm text-red-600">보내는 계좌와 받는 계좌가 같을 수 없습니다.</p>
      )}
      {saveError && <p role="alert" className="mt-1 text-sm text-red-600">{saveError}</p>}
      {locked && <p className="mt-1 text-sm text-green-700">저장됨</p>}
    </li>
  )
}

const blank = (date: string, accountId: string): EntryInput => ({
  date, type: 'expense', amount: null, accountId, toAccountId: '', categoryId: '', memo: '', months: 1,
})

export default function BulkEntry({ onSaved }: { onSaved?: () => void }) {
  const { accounts, categories, memos, reload } = useEntryData()
  const [rows, setRows] = useState<{ key: number; init: EntryInput }[]>([
    { key: 0, init: blank(todayStr(), '') },
  ])
  return (
    <>
    <datalist id="bulk-memos">{memos.map((m) => <option key={m} value={m} />)}</datalist>
    <ul className="flex flex-col gap-2">
      {rows.map((r, i) => (
        <Row
          key={r.key}
          initial={r.init}
          accounts={accounts}
          categories={categories}
          isLast={i === rows.length - 1}
          onSaved={(saved) => {
            setRows((cur) =>
              i === cur.length - 1
                ? [...cur, { key: cur.length, init: blank(saved.date, saved.accountId) }]
                : cur,
            )
            void reload()
            onSaved?.()
          }}
        />
      ))}
    </ul>
    </>
  )
}
