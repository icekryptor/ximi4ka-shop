import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import '../lab.css'
import { SchemeLab } from './SchemeLab'

// Стенд тройных цветовых схем продуктов: готовые варианты, редактор цвета
// с проверкой контраста и выгрузка выбранного в CSS для design-tokens.
// Как и основной стенд, только для разработки: в проде отдаёт 404.
export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: 'Стенд цветовых схем',
  robots: { index: false, follow: false },
}

export default function SchemeLabPage() {
  if (process.env.NODE_ENV === 'production') notFound()
  return <SchemeLab />
}
