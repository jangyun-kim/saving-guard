import { useState } from 'react'
import { enableSample, disableSample } from '@/samples/sampleSwitch'

const btn = 'rounded bg-blue-600 px-4 py-2 text-base font-medium text-white'

const ERRORS: Record<string, string> = {
  'user-data-exists': '기존 데이터가 있어 샘플 데이터를 켤 수 없습니다.',
  'synced-device': '동기화한 기기에서는 샘플을 켤 수 없습니다',
}

export default function SampleSection({ onChanged }: { onChanged: () => Promise<void> }) {
  const [msg, setMsg] = useState('')

  async function toggle(on: boolean) {
    setMsg('')
    let next: string
    try {
      await (on ? enableSample() : disableSample())
      next = on ? '샘플 데이터를 켰습니다.' : '샘플 데이터를 껐습니다.'
    } catch (e) {
      next = ERRORS[e instanceof Error ? e.message : ''] ?? '샘플 데이터 처리 중 오류가 발생했습니다.'
    }
    try {
      // wait for the page to reload its data so the message means "done" and later typing is not overwritten
      await onChanged()
    } catch {
      next = '화면을 새로 고치지 못했습니다. 다시 열어 주세요.'
    }
    setMsg(next)
  }

  return (
    <section className="flex flex-col gap-3">
      <h3 className="text-lg font-bold">샘플 데이터</h3>
      <div className="flex gap-2">
        <button type="button" className={btn} onClick={() => void toggle(true)}>샘플 데이터 켜기</button>
        <button type="button" className={btn} onClick={() => void toggle(false)}>샘플 데이터 끄기</button>
      </div>
      {msg && <p role="status">{msg}</p>}
    </section>
  )
}
