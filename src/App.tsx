import { useEffect, useState } from 'react'
import Nav, { TABS, type Tab } from '@/ui/nav'
import { usePrivacy } from '@/ui/privacy'
import { useShortcuts } from '@/ui/shortcuts'
import HomePage from '@/ui/HomePage'
import TransactionsPage from '@/ui/TransactionsPage'
import AnalysisPage from '@/ui/AnalysisPage'
import SettingsPage from '@/ui/SettingsPage'
import PurchaseCalculator from '@/ui/PurchaseCalculator'

export default function App() {
  const [tab, setTab] = useState<Tab>('홈')
  const [calc, setCalc] = useState(false)
  const [epoch, setEpoch] = useState(0)
  const [focusTick, setFocusTick] = useState(0)
  const { hidden, toggle } = usePrivacy()
  const openCalc = () => setCalc(true)
  useShortcuts({
    onNew: () => { setCalc(false); setTab('거래'); setFocusTick((n) => n + 1) },
    onTab: (i) => { setCalc(false); setTab(TABS[i]) },
    onPrivacy: toggle,
  })
  useEffect(() => {
    if (focusTick === 0) return
    const start = Date.now()
    let raf = 0
    const tryFocus = () => {
      const label = Array.from(document.querySelectorAll('label')).find((l) => l.textContent === '금액')
      const el = label?.htmlFor ? document.getElementById(label.htmlFor) : null
      if (el) el.focus()
      else if (Date.now() - start < 500) raf = requestAnimationFrame(tryFocus)
    }
    raf = requestAnimationFrame(tryFocus)
    return () => cancelAnimationFrame(raf)
  }, [focusTick])
  return (
    <div className="min-h-screen md:pl-40">
      <header className="flex items-center justify-between p-4 pb-0">
        <h1 className="text-2xl font-bold">자산관리</h1>
        <button
          type="button"
          aria-pressed={hidden}
          onClick={toggle}
          className="rounded border border-gray-300 px-3 py-2 text-base"
        >
          <span aria-hidden="true">{hidden ? '🙈' : '👁'}</span> {hidden ? '금액 보이기' : '금액 숨기기'}
        </button>
      </header>
      <main className="p-4 pb-24">
        {calc ? (
          <PurchaseCalculator
            onClose={() => setCalc(false)}
            onCommitted={() => {
              setCalc(false)
              setTab('홈')
              setEpoch((e) => e + 1)
            }}
          />
        ) : (
          <>
            {tab === '홈' && <HomePage key={epoch} onOpenSettings={() => setTab('설정')} onOpenCalculator={openCalc} />}
            {tab === '거래' && <TransactionsPage key={epoch} onOpenCalculator={openCalc} />}
            {tab === '분석' && <AnalysisPage key={epoch} />}
            {tab === '설정' && <SettingsPage />}
          </>
        )}
      </main>
      <Nav active={tab} onChange={(t) => { setCalc(false); setTab(t) }} />
    </div>
  )
}
