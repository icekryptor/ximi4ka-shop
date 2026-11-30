import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import './lab-system.css'
import './lab-fonts.css'
import './lab.css'
import { DesignLab } from './DesignLab'

// Стенд дизайн-системы 2026 («магия химии»): здесь владелец выбирает шрифтовую
// пару, палитру и тройные схемы продуктов до раскатки по сайту.
//
// Как и `specimen-fixture`, маршрут только для разработки: в проде отдаёт 404,
// лежит вне группы (public) — без шапки, подвала и запросов к api, поэтому
// открывается без поднятой базы.
export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: 'Стенд дизайн-системы 2026',
  robots: { index: false, follow: false },
}

export default function DesignLabPage() {
  if (process.env.NODE_ENV === 'production') notFound()
  return <DesignLab />
}
