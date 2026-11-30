import Image from 'next/image'
import { LEARN_URL } from '@/lib/promoSlides'

// Баннер обучающей платформы в кабинете. Намеренно спокойный (песочный фон,
// тонкая рамка, тёмный текст, контурная кнопка), чтобы не перетягивать
// внимание с карточек кабинета; заголовок и кнопка — как у баннера платформы
// в сайдбаре статьи. Аккаунт ximi4ka общий для магазина и платформы
// (вход через ximi4ka ID).
export function LearnBanner() {
  return (
    <section
      aria-labelledby="account-learn-heading"
      className="relative flex min-h-[10rem] flex-col justify-between gap-4 overflow-hidden rounded-2xl border border-[var(--color-lj-rule-soft)] bg-[var(--color-lj-sand)] px-5 py-4 text-[var(--color-lj-ink)]"
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -right-6 -bottom-6 hidden w-[11rem] rotate-[-8deg] overflow-hidden rounded-lg opacity-80 sm:block"
      >
        <Image
          src="/img/promo/learn-tablet-2.webp"
          alt=""
          width={1900}
          height={1133}
          sizes="176px"
          className="block h-auto w-full"
        />
      </div>
      <div className="relative flex flex-col gap-2 sm:max-w-[62%]">
        <h2
          id="account-learn-heading"
          className="m-0 font-lj-display font-[900] text-2xl tracking-[-0.03em]"
        >
          Наша обучающая платформа
        </h2>
        <p className="m-0 text-sm leading-[1.5] text-[rgba(10,10,10,0.72)]">
          Теория и интересные упражнения по химии. Входите тем же аккаунтом, что и в магазине, —
          доступен пробный период.
        </p>
      </div>
      <div className="relative">
        <a
          href={LEARN_URL}
          target="_blank"
          rel="noopener noreferrer"
          aria-label="Подробнее об обучающей платформе (откроется в новой вкладке)"
          className="inline-flex items-center gap-2 rounded-full border border-[var(--color-lj-brand-deep)] px-5 py-2 text-sm font-[700] text-[var(--color-lj-brand-deep)] transition hover:bg-[var(--color-lj-brand-deep)]/[0.06]"
        >
          Подробнее <span aria-hidden="true">↗</span>
        </a>
      </div>
    </section>
  )
}
