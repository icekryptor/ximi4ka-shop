import Image from 'next/image'
import { LEARN_THEME } from '@/lib/productThemes'
import { LEARN_URL } from '@/lib/promoSlides'
import { QUIET_CTA } from '@/components/quietCta'

// Баннер обучающей платформы в кабинете — в том же тихом стиле, что баннер
// платформы в сайдбаре статьи: белый фон, тонкая рамка, тёмный текст,
// приглушённый скриншот и светлая кнопка бренда (QUIET_CTA). Аккаунт ximi4ka
// общий для магазина и платформы (вход через ximi4ka ID).
export function LearnBanner() {
  return (
    <section
      aria-labelledby="account-learn-heading"
      data-theme={LEARN_THEME}
      className="relative flex min-h-[10rem] flex-col justify-between gap-4 overflow-hidden rounded-2xl border border-[var(--color-lj-rule)] bg-white px-5 py-4 text-[var(--color-lj-ink)]"
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute right-5 bottom-4 hidden w-[9.5rem] overflow-hidden rounded-[8px] border border-[var(--color-lj-rule-soft)] opacity-90 saturate-[0.8] sm:block"
      >
        <Image
          src="/img/promo/learn-tablet-2.webp"
          alt=""
          width={1900}
          height={1133}
          sizes="152px"
          className="block h-auto w-full"
        />
      </div>
      <div className="relative flex flex-col gap-2 sm:max-w-[62%]">
        <p className="m-0 inline-flex items-center gap-2 font-lj-mono text-[length:var(--text-lj-mono-xs)] uppercase tracking-[0.08em] text-[var(--x-ink-2)] before:h-2 before:w-2 before:rounded-full before:bg-[var(--color-lj-brand)] before:content-['']">
          learn.ximi4ka.ru
        </p>
        <h2
          id="account-learn-heading"
          className="m-0 font-lj-display text-2xl tracking-[-0.03em] font-semibold"
        >
          Наша обучающая платформа
        </h2>
        <p className="m-0 text-sm leading-[1.5] text-[var(--x-ink-2)]">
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
          className={`${QUIET_CTA} inline-flex items-center gap-2 rounded-full px-5 py-2.5 text-sm font-semibold`}
        >
          Подробнее <span aria-hidden="true">↗</span>
        </a>
      </div>
    </section>
  )
}
