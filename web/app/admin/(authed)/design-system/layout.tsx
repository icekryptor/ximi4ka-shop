import type { Metadata } from 'next'
import { DesignSystemTabs } from './DesignSystemTabs'

// Раздел «Дизайн-система»: стенды (те же, что в разработке на /ru/design-lab)
// и запросы на изменение системы. Доступен всем вошедшим в админку.
export const metadata: Metadata = {
  title: 'Дизайн-система',
  robots: { index: false, follow: false },
}

export default function DesignSystemLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <div>
      <DesignSystemTabs />
      {children}
    </div>
  )
}
