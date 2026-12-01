import type { Metadata } from 'next'
import { getPublicSettings } from '@/lib/api'
import { CoinsCard } from '../_components/CoinsCard'
import { LearnBanner } from '../_components/LearnBanner'
import { MaterialsLink } from '../_components/MaterialsLink'
import { OrdersList } from '../_components/OrdersList'
import { ProfileCard } from '../_components/ProfileCard'

export const metadata: Metadata = {
  title: 'Личный кабинет — Химичка',
  robots: { index: false, follow: false },
}

// Одна страница: сверху плашка с личными данными, под ней рядом химикоины и баннер
// обучающей платформы, ниже история заказов.
// Процент кэшбека; null — программа выключена или настройки не пришли.
async function coinsCashbackPercent(): Promise<number | null> {
  try {
    return (await getPublicSettings())?.coins?.cashbackPercent ?? null
  } catch {
    return null
  }
}

export default async function AccountPage() {
  const cashbackPercent = await coinsCashbackPercent()
  return (
    <div className="flex flex-col gap-10">
      <ProfileCard />
      {/* Колонки поровну; выключенная программа без баланса — карточки нет, баннер
          растягивается на всю ширину. */}
      <div className="flex flex-col gap-6 md:flex-row [&>*]:md:flex-1">
        <CoinsCard cashbackPercent={cashbackPercent} />
        <LearnBanner />
      </div>
      <MaterialsLink />
      <section aria-labelledby="account-orders-heading" className="flex flex-col gap-4">
        <h2
          id="account-orders-heading"
          className="font-lj-display text-2xl tracking-[-0.03em] text-[var(--color-lj-ink)] font-semibold"
        >
          Мои заказы
        </h2>
        <OrdersList />
      </section>
    </div>
  )
}
