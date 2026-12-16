import { useEffect, useRef } from 'react'

export interface ShortcutHandlers {
  onNew(): void
  onTab(i: 0 | 1 | 2 | 3): void
  onPrivacy(): void
}

function isEditable(el: EventTarget | null): boolean {
  if (!(el instanceof HTMLElement)) return false
  return ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName) || el.isContentEditable || el.contentEditable === 'true'
}

export function useShortcuts(handlers: ShortcutHandlers) {
  const ref = useRef(handlers)
  ref.current = handlers
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.ctrlKey || e.metaKey || e.altKey || e.isComposing || e.repeat) return
      if (isEditable(e.target) || isEditable(document.activeElement)) return
      const h = ref.current
      const m = /^(?:Digit|Numpad)([1-4])$/.exec(e.code)
      if (e.code === 'KeyN') h.onNew()
      else if (e.code === 'KeyP') h.onPrivacy()
      else if (m) h.onTab((Number(m[1]) - 1) as 0 | 1 | 2 | 3)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
}
