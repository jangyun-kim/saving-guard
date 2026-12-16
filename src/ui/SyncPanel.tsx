import { useCallback, useEffect, useRef, useState } from 'react'
import { db, type ConflictRecord, type TableName } from '@/db/db'
import type { Base } from '@/domain/types'
import { DriveStore } from '@/sync/drive'
import { clearGoogleToken, getGoogleToken, isGoogleConfigured } from '@/sync/googleAuth'
import { LAST_SYNC_KEY, syncNow, type RemoteStore } from '@/sync/syncService'

const input = 'rounded border border-gray-300 px-3 py-2 text-base'
const btn = 'rounded bg-blue-600 px-4 py-2 text-base font-medium text-white disabled:opacity-50'

const ERRORS: Record<string, string> = {
  'bad-passphrase': '암호가 맞지 않습니다',
  'invalid-blob': '동기화 파일이 올바르지 않습니다',
  'drive-auth': '구글 로그인이 필요합니다',
  'sync-conflict-retry-exhausted': '다른 기기에서 동시에 변경되었습니다. 다시 시도해 주세요',
  'sample-active': '샘플 데이터를 끈 뒤 동기화하세요',
  'auth-timeout': '로그인 창이 응답하지 않습니다. 다시 시도해 주세요',
}

export const APK_NOTICE = '앱(APK)에서는 구글 로그인이 차단될 수 있습니다. 동기화는 브라우저/PWA에서 사용하세요.'

function isNativeApp(): boolean {
  try {
    const cap = (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor
    return cap?.isNativePlatform?.() === true
  } catch {
    return false
  }
}
const errText = (e: unknown) => ERRORS[e instanceof Error ? e.message : ''] ?? '동기화에 실패했습니다. 잠시 후 다시 시도해 주세요'

function lastSyncText(): string {
  const n = Number(localStorage.getItem(LAST_SYNC_KEY))
  return n > 0 ? new Date(n).toLocaleString('ko-KR') : '아직 없음'
}

export default function SyncPanel({ store: injected, onChanged }: { store?: RemoteStore; onChanged?: () => void }) {
  const [passphrase, setPassphrase] = useState('') // memory only, never persisted
  const [busy, setBusy] = useState(false)
  const [summary, setSummary] = useState('')
  const [error, setError] = useState('')
  const [last, setLast] = useState(lastSyncText)
  const [conflicts, setConflicts] = useState<ConflictRecord[]>([])
  const running = useRef(false)
  const configured = isGoogleConfigured()
  const canSync = !!injected || configured
  const [native] = useState(isNativeApp)

  const loadConflicts = useCallback(async () => setConflicts((await db.conflicts.toArray()).sort((a, b) => b.at - a.at)), [])
  useEffect(() => { void loadConflicts() }, [loadConflicts])

  async function run() {
    if (running.current || !passphrase || !canSync) return
    running.current = true
    setBusy(true); setSummary(''); setError('')
    try {
      const store = injected ?? new DriveStore({ getToken: getGoogleToken })
      const r = await syncNow({ store, passphrase })
      setSummary(`올림 ${r.pushed}건 / 받음 ${r.pulled}건 / 충돌 ${r.conflicts}건`)
    } catch (e) {
      if (e instanceof Error && e.message === 'drive-auth') clearGoogleToken()
      setError(errText(e))
    } finally {
      running.current = false
      setBusy(false)
      setLast(lastSyncText())
      onChanged?.() // local merge may have committed even if the push failed
      await loadConflicts()
    }
  }

  async function restore(c: ConflictRecord) {
    // Written directly (not repo.put/touch): updatedAt must beat the winner currently stored,
    // even if that winner came from a device with a fast clock.
    const t = c.table as TableName
    const lost = c.lost as Base
    const cur = (await db.table(t).get(lost.id)) as Base | undefined
    await db.table(t).put({ ...lost, deleted: lost.deleted ?? false, updatedAt: Math.max(Date.now(), cur?.updatedAt ?? 0) + 1 })
    await db.conflicts.delete(c.id)
    await loadConflicts()
    onChanged?.()
  }
  async function dismiss(c: ConflictRecord) {
    await db.conflicts.delete(c.id)
    await loadConflicts()
  }

  return (
    <section className="flex flex-col gap-3">
      <h3 className="text-lg font-bold">동기화(구글 드라이브)</h3>
      {native && <p role="note" className="text-amber-700">{APK_NOTICE}</p>}
      {!configured && (
        <p role="note" className="text-amber-700">
          구글 연동 설정이 필요합니다. 설정 방법은 docs/setup-google-oauth.md 를 확인해 주세요.
        </p>
      )}
      <div className="flex flex-col gap-1">
        <label htmlFor="sync-pass" className="text-base font-medium">동기화 암호</label>
        <input id="sync-pass" type="password" autoComplete="off" className={input} value={passphrase}
          onChange={(e) => setPassphrase(e.target.value)} />
        <p className="text-sm text-red-700">암호를 잃어버리면 복구할 수 없습니다. 모든 기기에서 같은 암호를 사용하세요.</p>
      </div>
      <button type="button" className={btn} disabled={busy || !passphrase || !canSync} onClick={() => void run()}>
        지금 동기화
      </button>
      {busy && <p role="status">동기화 중…</p>}
      {summary && <p role="status" className="text-green-700">{summary}</p>}
      {error && <p role="alert" className="text-red-600">{error}</p>}
      <p className="text-sm text-gray-600">마지막 동기화: {last}</p>

      {conflicts.length > 0 && (
        <div className="flex flex-col gap-2">
          <h4 className="font-bold">충돌 기록</h4>
          <ul className="flex flex-col gap-2">
            {conflicts.map((c) => (
              <li key={c.id} className="flex items-center justify-between gap-2 rounded border border-gray-200 p-2 text-sm">
                <span>{c.table} · {new Date(c.at).toLocaleString('ko-KR')}</span>
                <span className="flex gap-2">
                  <button type="button" className={btn} onClick={() => void restore(c)}>복원</button>
                  <button type="button" className="rounded border border-gray-300 px-4 py-2" onClick={() => void dismiss(c)}>지우기</button>
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  )
}
