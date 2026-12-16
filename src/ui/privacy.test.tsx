import { fireEvent, render, renderHook, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { db } from '@/db/db'
import { repo, SETTINGS_ID } from '@/db/repo'
import HomePage from '@/ui/HomePage'
import { Money, PrivacyProvider, usePrivacy } from '@/ui/privacy'
import { useShortcuts } from '@/ui/shortcuts'

beforeEach(async () => {
  localStorage.clear()
  await Promise.all(db.tables.map((t) => t.clear()))
})

function Toggle() {
  const { hidden, toggle } = usePrivacy()
  return <button onClick={toggle}>{hidden ? 'H' : 'V'}</button>
}

describe('Money / privacy', () => {
  it('Z9: money cells use tabular numbers (shown and masked)', () => {
    render(<PrivacyProvider><Money value={1234} /></PrivacyProvider>)
    expect(screen.getByText('1,234원')).toHaveClass('tabular-nums')
    localStorage.setItem('privacy-hidden', '1')
    render(<PrivacyProvider><Money value={1234} /></PrivacyProvider>)
    expect(screen.getByLabelText('금액 숨김')).toHaveClass('tabular-nums')
  })

  it('shows amount normally and masks when hidden', async () => {
    const { rerender } = render(<PrivacyProvider><Money value={1500000} /></PrivacyProvider>)
    expect(screen.getByText('1,500,000원')).toBeInTheDocument()
    localStorage.setItem('privacy-hidden', '1')
    rerender(<div />)
    render(<PrivacyProvider><Money value={1500000} /></PrivacyProvider>)
    expect(screen.getByLabelText('금액 숨김')).toHaveTextContent('•••,•••')
    expect(screen.queryByText('1,500,000원')).toBeNull()
  })

  it('toggle persists to localStorage', async () => {
    render(<PrivacyProvider><Toggle /></PrivacyProvider>)
    await userEvent.click(screen.getByRole('button'))
    expect(screen.getByRole('button')).toHaveTextContent('H')
    expect(localStorage.getItem('privacy-hidden')).toBe('1')
    await userEvent.click(screen.getByRole('button'))
    expect(localStorage.getItem('privacy-hidden')).toBe('0')
  })

  it('Home page masks capacity when hidden', async () => {
    await repo.put('settings', {
      id: SETTINGS_ID, updatedAt: 1, deleted: false, monthlyIncome: 3000000, payday: 25, fixedCosts: 900000,
      dateBudget: 300000, otherBudget: null, monthlySavingsTarget: null, recoveryMonths: 6,
    } as never)
    localStorage.setItem('privacy-hidden', '1')
    render(<PrivacyProvider><HomePage onOpenSettings={() => {}} onOpenCalculator={() => {}} /></PrivacyProvider>)
    const masked = await screen.findAllByLabelText('금액 숨김')
    expect(masked.length).toBeGreaterThan(0)
    expect(screen.queryByText(/\d{3},\d{3}원/)).toBeNull()
  })
})

describe('useShortcuts', () => {
  const setup = () => {
    const h = { onNew: vi.fn(), onTab: vi.fn(), onPrivacy: vi.fn() }
    const r = renderHook(() => useShortcuts(h))
    return { h, ...r }
  }
  it('N fires onNew, P privacy, 3 -> tab 2', () => {
    const { h } = setup()
    fireEvent.keyDown(window, { key: 'N', code: 'KeyN' })
    fireEvent.keyDown(window, { key: 'p', code: 'KeyP' })
    fireEvent.keyDown(window, { key: '3', code: 'Digit3' })
    expect(h.onNew).toHaveBeenCalledTimes(1)
    expect(h.onPrivacy).toHaveBeenCalledTimes(1)
    expect(h.onTab).toHaveBeenCalledWith(2)
  })
  it('ignored while input focused or with ctrl', () => {
    const { h } = setup()
    const i = document.createElement('input')
    document.body.appendChild(i)
    i.focus()
    fireEvent.keyDown(i, { key: 'n', code: 'KeyN' })
    i.remove()
    fireEvent.keyDown(window, { key: 'n', code: 'KeyN', ctrlKey: true })
    expect(h.onNew).not.toHaveBeenCalled()
  })
  it('works on Korean layout via code; ignores repeat and composition', () => {
    const { h } = setup()
    fireEvent.keyDown(window, { key: 'ㅜ', code: 'KeyN' })
    expect(h.onNew).toHaveBeenCalledTimes(1)
    fireEvent.keyDown(window, { key: 'ㅔ', code: 'KeyP' })
    fireEvent.keyDown(window, { key: 'ㅔ', code: 'KeyP', repeat: true })
    expect(h.onPrivacy).toHaveBeenCalledTimes(1)
    fireEvent.keyDown(window, { key: 'Process', code: 'KeyN', isComposing: true })
    fireEvent.keyDown(window, { key: '2', code: 'Numpad2' })
    fireEvent.keyDown(window, { key: 'n', code: 'KeyN', metaKey: true })
    fireEvent.keyDown(window, { key: 'n', code: 'KeyN', altKey: true })
    expect(h.onNew).toHaveBeenCalledTimes(1)
    expect(h.onTab).toHaveBeenCalledWith(1)
  })
  it('removes listener on unmount', () => {
    const { h, unmount } = setup()
    unmount()
    fireEvent.keyDown(window, { key: 'n', code: 'KeyN' })
    expect(h.onNew).not.toHaveBeenCalled()
  })
})

describe('Holdings masking', () => {
  it('hides valuation digits when hidden', async () => {
    const { default: HoldingsSection } = await import('@/ui/HoldingsSection')
    await db.holdings.put({ id: 'h1', updatedAt: 1, deleted: false, name: '주식', valuation: 1234567 } as never)
    localStorage.setItem('privacy-hidden', '1')
    render(<PrivacyProvider><HoldingsSection reloadKey={0} /></PrivacyProvider>)
    expect(await screen.findByLabelText('금액 숨김')).toHaveTextContent('•••,•••')
    expect(screen.queryByText(/1,234,567/)).toBeNull()
  })
})
