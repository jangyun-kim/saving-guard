import { useId, useState, type Ref } from 'react'
import { parseAmount } from '@/domain/money'

interface Props {
  label: string
  value: number | null
  onChange: (n: number | null) => void
  onInvalid?: (invalid: boolean) => void
  inputRef?: Ref<HTMLInputElement>
  onKeyDown?: (e: React.KeyboardEvent<HTMLInputElement>) => void
  disabled?: boolean
  /** Accept 0 (e.g. "no date budget"); otherwise amounts must be >= 1. */
  allowZero?: boolean
}

export default function AmountInput({ label, value, onChange, onInvalid, inputRef, onKeyDown, disabled, allowZero }: Props) {
  const id = useId()
  const parse = (t: string) => parseAmount(t, { allowZero })
  const [text, setText] = useState(value === null ? '' : value.toLocaleString('en-US'))
  const [error, setError] = useState<string | null>(null)

  // Sync the text with a new `value` during render (not in an effect) so the field never shows a
  // stale amount for a frame after the parent reloads (e.g. sample on/off) — see final-fix F1.
  const [prevValue, setPrevValue] = useState(value)
  if (value !== prevValue) {
    setPrevValue(value)
    if (value !== null && value !== parse(text)) {
      setText(value.toLocaleString('en-US'))
      setError(null)
    } else if (value === null && parse(text) !== null) {
      setText('') // parent cleared a previously valid value
      setError(null)
    }
  }

  function handle(raw: string) {
    if (raw.trim() === '') {
      setText('')
      setError(null)
      onInvalid?.(false)
      onChange(null)
      return
    }
    const n = parse(raw.replace(/,/g, '')) // re-grouping while typing inserts commas
    if (n === null) {
      setText(raw)
      setError(allowZero ? '0 이상의 숫자만 입력해 주세요.' : '1 이상의 숫자만 입력해 주세요.')
      onInvalid?.(true)
      onChange(null)
      return
    }
    setText(n.toLocaleString('en-US'))
    setError(null)
    onInvalid?.(false)
    onChange(n)
  }

  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-base font-medium">{label}</label>
      <input
        id={id}
        ref={inputRef}
        disabled={disabled}
        onKeyDown={onKeyDown}
        type="text"
        inputMode="numeric"
        autoComplete="off"
        value={text}
        aria-invalid={error ? true : undefined}
        onChange={(e) => handle(e.target.value)}
        className="rounded border border-gray-300 px-3 py-2 text-base"
      />
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
    </div>
  )
}
