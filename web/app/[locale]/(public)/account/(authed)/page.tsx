import type { Metadata } from 'next'
import type { PublicReviewBonus } from '@ximi4ka-shop/shared/types/coins'
import { getPublicSettings } from '@/lib/api'
import { CoinsCard } from '../_components/CoinsCard'
import { LearnBanner } from '../_components/LearnBanner'
import { MaterialsLink } from '../_components/MaterialsLink'
import { OrdersList } from '../_components/OrdersList'
import { ProfileCard } from '../_components/ProfileCard'
import { ReviewBonusCard } from '../_components/ReviewBonusCard'

export const metadata: Metadata = {
  title: 'Личный кабинет — Химичка',
  robots: { index: false, follow: false },
}

// Одна страница: сверху плашка с личными данными, под ней рядом химикоины и баннер
// обучающей платформы, ниже история заказов.
// Настройки читаем один раз; null — программа выключена или настройки не пришли.
async function accountSettings(): Promise<{
  cashbackPercent: number | null
  reviewBonus: PublicReviewBonus | null
}> {
  try {
    const settings = await getPublicSettings()
    return {
      cashbackPercent: settings?.coins?.cashbackPercent ?? null,
      reviewBonus: settings?.reviewBonus ?? null,
    }
  } catch {
    return { cashbackPercent: null, reviewBonus: null }
  }
}

export default async function AccountPage() {
  const { cashbackPercent, reviewBonus } = await accountSettings()
  return (
    <div className="flex flex-col gap-10">
      <ProfileCard />
      {/* Колонки поровну; выключенная программа без баланса — карточки нет, баннер
          растягивается на всю ширину. */}
      <div className="flex flex-col gap-6 md:flex-row [&>*]:md:flex-1">
        <CoinsCard cashbackPercent={cashbackPercent} />
        <LearnBanner />
      </div>
      {reviewBonus && <ReviewBonusCard bonus={reviewBonus} />}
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
