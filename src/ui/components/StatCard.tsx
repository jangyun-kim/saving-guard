import type { ReactNode } from 'react'

export default function StatCard({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="rounded-lg border border-gray-200 bg-white p-4 shadow-sm">
      <h3 className="text-sm text-gray-600">{title}</h3>
      <div className="mt-2">{children}</div>
    </section>
  )
}
