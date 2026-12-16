export const TABS = ['홈', '거래', '분석', '설정'] as const
export type Tab = (typeof TABS)[number]

interface Props {
  active: Tab
  onChange: (t: Tab) => void
}

export default function Nav({ active, onChange }: Props) {
  return (
    <nav
      aria-label="주 메뉴"
      className="fixed inset-x-0 bottom-0 z-10 flex border-t border-gray-200 bg-white md:inset-y-0 md:right-auto md:w-40 md:flex-col md:border-r md:border-t-0"
    >
      {TABS.map((t) => (
        <button
          key={t}
          type="button"
          aria-current={t === active ? 'page' : undefined}
          onClick={() => onChange(t)}
          className={`flex-1 px-3 py-3 text-base md:flex-none md:text-left ${
            t === active ? 'font-bold text-blue-600' : 'text-gray-600'
          }`}
        >
          {t}
        </button>
      ))}
    </nav>
  )
}
