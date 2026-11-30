import Image from 'next/image'
import { LEARN_URL } from '@/lib/promoSlides'

// Баннер обучающей платформы в кабинете. Цвета и картинка — от слайда «learn»
// промо-слайдера главной (lib/promoSlides.ts), чтобы баннер узнавался.
// Аккаунт ximi4ka общий для магазина и платформы (вход через ximi4ka ID).
export function LearnBanner() {
  return (
    <section
      aria-labelledby="account-learn-heading"
      className="relative flex min-h-[10rem] flex-col justify-between gap-4 overflow-hidden rounded-2xl px-5 py-4 text-white"
      style={{ background: 'linear-gradient(62.47deg, #363143 1.1133%, #8a5eb3 93.091%)' }}
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -right-10 -bottom-8 hidden w-[15rem] rotate-[-12deg] overflow-hidden rounded-xl border-4 border-white/80 shadow-lg sm:block"
      >
        <Image
          src="/img/promo/learn-tablet-2.webp"
          alt=""
          width={1900}
          height={1133}
          sizes="240px"
          className="block h-auto w-full"
        />
      </div>
      <div className="relative flex flex-col gap-2 sm:max-w-[60%]">
        <h2
          id="account-learn-heading"
          className="m-0 font-lj-display font-[900] text-2xl tracking-[-0.03em]"
        >
          Обучающая платформа
        </h2>
        <p className="m-0 text-sm leading-[1.5] opacity-90">
          Теория и интересные упражнения по химии. Входите тем же аккаунтом, что и в магазине, —
          доступен пробный период.
        </p>
      </div>
      <div className="relative">
        <a
          href={LEARN_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-2 rounded-full bg-white px-5 py-2.5 text-sm font-[700] text-[#363143] transition hover:bg-white/85"
        >
          Перейти на платформу <span aria-hidden="true">↗</span>
        </a>
      </div>
    </section>
  )
}
