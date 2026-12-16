import { useRef, useState } from 'react'
import { exportAll, importAll, parseBackup } from '@/db/backup'

const btn = 'rounded bg-blue-600 px-4 py-2 text-base font-medium text-white'

function localDateStamp(d = new Date()) {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}`
}

function download(name: string, json: string) {
  const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
}

export default function BackupSection({ onImported }: { onImported?: () => void }) {
  const [mode, setMode] = useState<'merge' | 'replace'>('merge')
  const [file, setFile] = useState<File | null>(null)
  const [confirming, setConfirming] = useState(false)
  const [msg, setMsg] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)

  async function doExport() {
    setMsg(''); setErr('')
    try {
      download(`asset-manager-backup-${localDateStamp()}.json`, await exportAll())
      setMsg('백업 파일을 내보냈습니다.')
    } catch {
      setErr('내보내기에 실패했습니다.')
    }
  }

  async function run() {
    if (!file || busy) return
    setBusy(true); setMsg(''); setErr(''); setConfirming(false)
    try {
      const text = await file.text()
      parseBackup(text) // reject a bad file before anything else happens
      if (mode === 'replace') {
        // I5a: safety copy of the current data first; if that fails, do not replace anything
        try {
          download(`asset-manager-before-restore-${localDateStamp()}.json`, await exportAll())
        } catch {
          setErr('현재 데이터를 백업하지 못해 덮어쓰기를 중단했습니다.')
          return
        }
      }
      const r = await importAll(text, mode)
      setMsg(`${r.imported}건을 가져왔습니다.`)
      setFile(null)
      if (fileRef.current) fileRef.current.value = ''
      onImported?.()
    } catch (e) {
      setErr(e instanceof Error && e.message ? e.message : '가져오기에 실패했습니다.')
    } finally {
      setBusy(false)
    }
  }

  function onImportClick() {
    if (!file) return setErr('가져올 파일을 선택해 주세요.')
    if (mode === 'replace') return setConfirming(true)
    void run()
  }

  return (
    <section className="flex flex-col gap-3">
      <h3 className="text-lg font-bold">백업</h3>
      <div><button type="button" className={btn} onClick={() => void doExport()}>내보내기</button></div>
      <div className="flex flex-col gap-1">
        <label htmlFor="backup-file" className="text-base font-medium">가져오기 파일</label>
        <input
          id="backup-file" ref={fileRef} type="file" accept="application/json,.json"
          onChange={(e) => { setFile(e.target.files?.[0] ?? null); setConfirming(false); setErr(''); setMsg('') }}
        />
      </div>
      <fieldset className="flex gap-4">
        <legend className="text-base font-medium">가져오기 방식</legend>
        <label className="flex items-center gap-1">
          <input type="radio" name="backup-mode" checked={mode === 'merge'} onChange={() => { setMode('merge'); setConfirming(false) }} /> 병합
        </label>
        <label className="flex items-center gap-1">
          <input type="radio" name="backup-mode" checked={mode === 'replace'} onChange={() => setMode('replace')} /> 덮어쓰기
        </label>
      </fieldset>
      <div><button type="button" className={btn} onClick={onImportClick} disabled={busy}>가져오기</button></div>
      {confirming && (
        <div role="alertdialog" aria-label="덮어쓰기 확인" className="flex flex-col gap-2 rounded border border-red-300 p-3">
          <p>현재 데이터가 모두 대체됩니다. 계속할까요?</p>
          <p className="text-sm text-gray-700">
            진행하면 먼저 현재 데이터를 백업 파일로 내려받은 뒤(asset-manager-before-restore-날짜.json) 덮어씁니다.
            문제가 생기면 그 파일을 덮어쓰기로 다시 가져오세요.
          </p>
          <div className="flex gap-2">
            <button type="button" className="rounded bg-red-600 px-4 py-2 text-white" onClick={() => void run()}>덮어쓰기 진행</button>
            <button type="button" className="rounded border border-gray-300 px-4 py-2" onClick={() => setConfirming(false)}>취소</button>
          </div>
        </div>
      )}
      {msg && <p role="status" className="text-green-700">{msg}</p>}
      {err && <p role="alert" className="text-red-600">{err}</p>}
    </section>
  )
}
