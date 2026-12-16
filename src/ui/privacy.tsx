import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { formatKRW } from '@/domain/money'

const KEY = 'privacy-hidden'

function read(): boolean {
  try { return localStorage.getItem(KEY) === '1' } catch { return false }
}

interface Ctx { hidden: boolean; toggle(): void }
const PrivacyContext = createContext<Ctx>({ hidden: false, toggle() {} })

export function PrivacyProvider({ children }: { children: ReactNode }) {
  const [hidden, setHidden] = useState(read)
  const toggle = useCallback(() => {
    setHidden((h) => !h)
  }, [])
  const first = useRef(true)
  useEffect(() => {
    if (first.current) { first.current = false; return }
    try { localStorage.setItem(KEY, hidden ? '1' : '0') } catch { /* unavailable */ }
  }, [hidden])
  return <PrivacyContext.Provider value={{ hidden, toggle }}>{children}</PrivacyContext.Provider>
}

export const usePrivacy = () => useContext(PrivacyContext)

export const MASK = '•••,•••'

/** Plain-text variant for sentences (e.g. screen-reader text). */
export function useMoneyText() {
  const { hidden } = usePrivacy()
  return (n: number) => (hidden ? MASK : formatKRW(n))
}

export function Money({ value }: { value: number }) {
  const { hidden } = usePrivacy()
  // single rendering path for money: tabular digits so columns line up
  return hidden
    ? <span role="img" aria-label="금액 숨김" className="tabular-nums">{MASK}</span>
    : <span className="tabular-nums">{formatKRW(value)}</span>
}
