import { useCallback, useEffect, useRef, useState } from 'react'
import { repo } from '@/db/repo'
import { newId } from '@/domain/ids'
import type { Category } from '@/domain/types'

const input = 'rounded border border-gray-300 px-3 py-2 text-base'
const btn = 'rounded bg-blue-600 px-4 py-2 text-base font-medium text-white'

export const KIND_LABEL: Record<Category['kind'], string> = {
  fixed: '고정비', variable: '변동비', income: '수입',
}

/** Neutral starter names only (no amounts); added only when the user presses the button. */
const STARTER: { name: string; kind: Category['kind'] }[] = [
  { name: '주거/관리비', kind: 'fixed' },
  { name: '통신', kind: 'fixed' },
  { name: '보험', kind: 'fixed' },
  { name: '식비', kind: 'variable' },
  { name: '교통', kind: 'variable' },
  { name: '생활용품', kind: 'variable' },
  { name: '여가', kind: 'variable' },
  { name: '급여', kind: 'income' },
]

export default function CategoriesSection({ reloadKey = 0 }: { reloadKey?: number }) {
  const [cats, setCats] = useState<Category[]>([])
  const [name, setName] = useState('')
  const [kind, setKind] = useState<Category['kind']>('variable')
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(null)
  const [error, setError] = useState('')
  const [msg, setMsg] = useState('')
  const busy = useRef(false)

  const load = useCallback(async () => setCats(await repo.list<Category>('categories')), [])
  useEffect(() => { void load() }, [load, reloadKey])

  const clear = () => { setError(''); setMsg('') }

  async function add() {
    clear()
    const n = name.trim()
    if (!n) return setError('분류 이름을 입력해 주세요.')
    if (cats.some((c) => c.name === n && c.kind === kind)) return setError('같은 이름의 분류가 이미 있습니다.')
    await repo.put<Category>('categories', { id: newId(), updatedAt: 0, deleted: false, name: n, kind })
    setName('')
    await load()
  }

  async function rename() {
    if (!editing) return
    clear()
    const n = editing.name.trim()
    if (!n) return setError('분류 이름을 입력해 주세요.')
    const cur = cats.find((c) => c.id === editing.id)
    if (cur) await repo.put<Category>('categories', { ...cur, name: n })
    setEditing(null)
    await load()
  }

  async function addStarter() {
    if (busy.current) return
    busy.current = true
    clear()
    try {
      const current = await repo.list<Category>('categories')
      const have = new Set(current.map((c) => `${c.kind}\u0000${c.name}`))
      const missing = STARTER.filter((s) => !have.has(`${s.kind}\u0000${s.name}`))
      if (missing.length === 0) return setMsg('기본 분류가 이미 모두 있습니다.')
      for (const s of missing) {
        await repo.put<Category>('categories', { id: newId(), updatedAt: 0, deleted: false, ...s })
      }
      await load()
      setMsg(`기본 분류 ${missing.length}개를 추가했습니다.`)
    } finally {
      busy.current = false
    }
  }

  return (
    <section className="flex flex-col gap-4">
      <h3 className="text-lg font-bold">분류(카테고리)</h3>
      <p className="text-sm text-gray-600">
        고정비 분류는 설정의 고정비 합계에 이미 포함된 지출로 보고 저축 가능액 계산에서 빼지 않습니다.
        변동비 분류는 수입으로 입력하면 환불(지출 차감)로 처리됩니다.
      </p>
      <ul className="flex flex-col gap-2">
        {cats.map((c) => (
          <li key={c.id} className="flex items-center justify-between gap-2 rounded border border-gray-200 p-2">
            {editing?.id === c.id ? (
              <span className="flex flex-1 items-center gap-2">
                <input aria-label={`${c.name} 새 이름`} className={`${input} flex-1`} value={editing.name}
                  onChange={(e) => setEditing({ id: c.id, name: e.target.value })} />
                <button type="button" className={btn} onClick={() => void rename()}>이름 저장</button>
                <button type="button" className="rounded border border-gray-300 px-3 py-2" onClick={() => setEditing(null)}>취소</button>
              </span>
            ) : (
              <>
                <span>{c.name} ({KIND_LABEL[c.kind]})</span>
                <span className="flex gap-2">
                  <button type="button" aria-label={`${c.name} 이름 바꾸기`} className="text-blue-700"
                    onClick={() => { clear(); setEditing({ id: c.id, name: c.name }) }}>이름 바꾸기</button>
                  <button type="button" aria-label={`${c.name} 삭제`} className="text-red-600"
                    onClick={() => void repo.remove('categories', c.id).then(load)}>삭제</button>
                </span>
              </>
            )}
          </li>
        ))}
      </ul>
      <div className="flex flex-col gap-1">
        <label htmlFor="cat-name" className="text-base font-medium">분류 이름</label>
        <input id="cat-name" className={input} value={name} onChange={(e) => setName(e.target.value)} />
      </div>
      <div className="flex flex-col gap-1">
        <label htmlFor="cat-kind" className="text-base font-medium">분류 종류</label>
        <select id="cat-kind" className={input} value={kind} onChange={(e) => setKind(e.target.value as Category['kind'])}>
          {(Object.keys(KIND_LABEL) as Category['kind'][]).map((k) => (
            <option key={k} value={k}>{KIND_LABEL[k]}</option>
          ))}
        </select>
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={btn} onClick={() => void add()}>분류 추가</button>
        <button type="button" className="rounded border border-gray-300 px-4 py-2" onClick={() => void addStarter()}>
          기본 분류 추가
        </button>
      </div>
      {error && <p role="alert" className="text-red-600">{error}</p>}
      {msg && <p role="status" className="text-green-700">{msg}</p>}
    </section>
  )
}
