import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import '../lab.css'
import { BackgroundLab } from './BackgroundLab'

// Стенд библиотеки флюидных фонов (design-tokens/backgrounds.css): десять
// рисунков, переключение схемы продукта и модификаторов, шкала скруглений.
// Как и основной стенд, только для разработки: в проде отдаёт 404.
export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: 'Стенд флюидных фонов',
  robots: { index: false, follow: false },
}

export default function BackgroundLabPage() {
  if (process.env.NODE_ENV === 'production') notFound()
  return <BackgroundLab />
}
