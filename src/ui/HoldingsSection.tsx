import { useCallback, useEffect, useState } from 'react'
import { repo } from '@/db/repo'
import { newId } from '@/domain/ids'
import type { Holding } from '@/domain/types'
import { Money } from '@/ui/privacy'
import AmountInput from '@/ui/components/AmountInput'

const input = 'rounded border border-gray-300 px-3 py-2 text-base'
const btn = 'rounded bg-blue-600 px-4 py-2 text-base font-medium text-white'

export default function HoldingsSection({ reloadKey = 0 }: { reloadKey?: number }) {
  const [holdings, setHoldings] = useState<Holding[]>([])
  const [name, setName] = useState('')
  const [value, setValue] = useState<number | null>(null)
  const [valueInvalid, setValueInvalid] = useState(false)
  const [error, setError] = useState('')

  const load = useCallback(async () => setHoldings(await repo.list<Holding>('holdings')), [])
  useEffect(() => { void load() }, [load, reloadKey])

  async function add() {
    if (valueInvalid) return setError('평가금액이 올바르지 않습니다.')
    if (!name.trim() || value === null) return setError('이름과 평가금액을 입력해 주세요.')
    setError('')
    await repo.put<Holding>('holdings', { id: newId(), updatedAt: 0, deleted: false, name: name.trim(), valuation: value })
    setName(''); setValue(null)
    await load()
  }

  return (
    <section className="flex flex-col gap-4">
      <h3 className="text-lg font-bold">보유 자산</h3>
      <ul className="flex flex-col gap-2">
        {holdings.map((h) => (
          <li key={h.id} className="flex items-center justify-between rounded border border-gray-200 p-2">
            <span>{h.name} <Money value={h.valuation} /></span>
            <button type="button" aria-label={`${h.name} 보유 삭제`} className="text-red-600"
              onClick={() => void repo.remove('holdings', h.id).then(load)}>삭제</button>
          </li>
        ))}
      </ul>
      <div className="flex flex-col gap-1">
        <label htmlFor="hold-name" className="text-base font-medium">자산 이름</label>
        <input id="hold-name" className={input} value={name} onChange={(e) => setName(e.target.value)} />
      </div>
      <AmountInput label="평가금액" value={value} onChange={setValue} onInvalid={setValueInvalid} allowZero />
      <button type="button" className={btn} onClick={() => void add()}>자산 추가</button>
      {error && <p role="alert" className="text-red-600">{error}</p>}
    </section>
  )
}
