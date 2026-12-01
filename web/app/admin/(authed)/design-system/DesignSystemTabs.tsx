'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { activeTab, DESIGN_SYSTEM_TABS, requestHref } from './designSystemNav'

export function DesignSystemTabs() {
  const current = activeTab(usePathname())
  return (
    <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
      <nav aria-label="Разделы дизайн-системы" className="flex flex-wrap gap-1">
        {DESIGN_SYSTEM_TABS.map((tab) => {
          const active = tab.href === current.href
          return (
            <Link
              key={tab.href}
              href={tab.href}
              aria-current={active ? 'page' : undefined}
              className={`rounded-[var(--x-radius-pill)] px-4 py-2 text-sm font-semibold ${
                active
                  ? 'bg-brand text-white'
                  : 'border-brand-border text-brand-text hover:bg-brand-bg-soft border bg-white'
              }`}
            >
              {tab.label}
            </Link>
          )
        })}
      </nav>
      <Link
        href={requestHref(current.area)}
        className="border-brand text-brand hover:bg-brand rounded-[var(--x-radius-pill)] border bg-white px-4 py-2 text-sm font-semibold hover:text-white"
      >
        Предложить изменение
      </Link>
    </div>
  )
}
