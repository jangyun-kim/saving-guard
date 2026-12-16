import { useCallback, useEffect, useState } from 'react'
import { repo } from '@/db/repo'
import { newId } from '@/domain/ids'
import type { Account } from '@/domain/types'
import AmountInput from '@/ui/components/AmountInput'
import DayInput, { parseDay } from '@/ui/components/DayInput'

const input = 'rounded border border-gray-300 px-3 py-2 text-base'
const btn = 'rounded bg-blue-600 px-4 py-2 text-base font-medium text-white'
const KIND_LABEL: Record<Account['kind'], string> = {
  checking: '입출금', card: '카드', investment: '투자', cash: '현금',
}
const BUCKET_LABEL: Record<NonNullable<Account['bucket']>, string> = {
  salary: '월급통장', fixed: '고정지출', date: '데이트',
}

export default function AccountsSection({ reloadKey = 0 }: { reloadKey?: number }) {
  const [accounts, setAccounts] = useState<Account[]>([])
  const [name, setName] = useState('')
  const [kind, setKind] = useState<Account['kind']>('checking')
  const [bucket, setBucket] = useState<'' | NonNullable<Account['bucket']>>('')
  const [closing, setClosing] = useState('')
  const [payment, setPayment] = useState('')
  const [opening, setOpening] = useState<number | null>(null)
  const [openingInvalid, setOpeningInvalid] = useState(false)
  const [error, setError] = useState('')

  const load = useCallback(async () => setAccounts(await repo.list<Account>('accounts')), [])
  useEffect(() => { void load() }, [load, reloadKey])

  async function add() {
    const n = name.trim()
    if (!n) return setError('계좌 이름을 입력해 주세요.')
    if (openingInvalid) return setError('시작 잔액이 올바르지 않습니다.')
    const acc: Account = { id: newId(), updatedAt: 0, deleted: false, name: n, kind, openingBalance: opening ?? 0 }
    if (kind === 'checking' && bucket) acc.bucket = bucket
    if (kind === 'card') {
      const c = parseDay(closing), p = parseDay(payment)
      if (c === null || p === null) return setError('마감일과 결제일은 1~31 사이로 입력해 주세요.')
      acc.closingDay = c
      acc.paymentDay = p
    }
    setError('')
    await repo.put('accounts', acc)
    setName(''); setKind('checking'); setBucket(''); setClosing(''); setPayment(''); setOpening(null)
    await load()
  }

  return (
    <section className="flex flex-col gap-4">
      <h3 className="text-lg font-bold">계좌</h3>
      <ul className="flex flex-col gap-2">
        {accounts.map((a) => (
          <li key={a.id} className="flex items-center justify-between rounded border border-gray-200 p-2">
            <span>
              {a.name} ({KIND_LABEL[a.kind]}{a.bucket ? `·${BUCKET_LABEL[a.bucket]}` : ''}
              {a.kind === 'card' ? ` · 마감 ${a.closingDay}일/결제 ${a.paymentDay}일` : ''})
            </span>
            <button type="button" aria-label={`${a.name} 삭제`} className="text-red-600"
              onClick={() => void repo.remove('accounts', a.id).then(load)}>삭제</button>
          </li>
        ))}
      </ul>
      <div className="flex flex-col gap-1">
        <label htmlFor="acc-name" className="text-base font-medium">계좌 이름</label>
        <input id="acc-name" className={input} value={name} onChange={(e) => setName(e.target.value)} />
      </div>
      <div className="flex flex-col gap-1">
        <label htmlFor="acc-kind" className="text-base font-medium">계좌 종류</label>
        <select id="acc-kind" className={input} value={kind} onChange={(e) => setKind(e.target.value as Account['kind'])}>
          {(Object.keys(KIND_LABEL) as Account['kind'][]).map((k) => (
            <option key={k} value={k}>{KIND_LABEL[k]}</option>
          ))}
        </select>
      </div>
      {kind === 'checking' && (
        <div className="flex flex-col gap-1">
          <label htmlFor="acc-bucket" className="text-base font-medium">버킷</label>
          <select id="acc-bucket" className={input} value={bucket} onChange={(e) => setBucket(e.target.value as typeof bucket)}>
            <option value="">선택 안 함</option>
            {(Object.keys(BUCKET_LABEL) as NonNullable<Account['bucket']>[]).map((b) => (
              <option key={b} value={b}>{BUCKET_LABEL[b]}</option>
            ))}
          </select>
        </div>
      )}
      {kind === 'card' && (
        <>
          <DayInput label="카드 마감일" text={closing} onText={setClosing} />
          <DayInput label="카드 결제일" text={payment} onText={setPayment} />
        </>
      )}
      <AmountInput label="시작 잔액" value={opening} onChange={setOpening} onInvalid={setOpeningInvalid} allowZero />
      <button type="button" className={btn} onClick={() => void add()}>계좌 추가</button>
      {error && <p role="alert" className="text-red-600">{error}</p>}
    </section>
  )
}
