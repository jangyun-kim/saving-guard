import { useId } from 'react'

export function parseDay(s: string): number | null {
  if (!/^\d{1,2}$/.test(s.trim())) return null
  const n = Number(s)
  return n >= 1 && n <= 31 ? n : null
}

interface Props {
  label: string
  text: string
  onText: (t: string) => void
}

/** Controlled day-of-month (1-31) text input; empty is allowed, invalid shows an inline alert. */
export default function DayInput({ label, text, onText }: Props) {
  const id = useId()
  const invalid = text.trim() !== '' && parseDay(text) === null
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-base font-medium">{label}</label>
      <input
        id={id}
        type="text"
        inputMode="numeric"
        autoComplete="off"
        value={text}
        aria-invalid={invalid ? true : undefined}
        onChange={(e) => onText(e.target.value)}
        className="rounded border border-gray-300 px-3 py-2 text-base"
      />
      {invalid && <p role="alert" className="text-sm text-red-600">1~31 사이의 날짜를 입력해 주세요.</p>}
    </div>
  )
}
