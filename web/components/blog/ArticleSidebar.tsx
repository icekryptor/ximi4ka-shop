import Image from 'next/image'
import { LEARN_THEME } from '@/lib/productThemes'
import Link from 'next/link'
import type { Product } from '@ximi4ka-shop/shared'
import { LEARN_URL, buildPromoSlides } from '@/lib/promoSlides'
import { TELEGRAM_CHANNEL_URL } from '@/lib/contacts'
import { QUIET_CTA } from '@/components/quietCta'
import { KitsCarousel, type KitSlide } from './KitsCarousel'
import { SidebarBannerRotator } from './SidebarBannerRotator'

/**
 * Общая оболочка баннеров сайдбара: все три одной высоты (решение владельца) и
 * одного тихого вида — белый фон, тонкая рамка, тёмный текст. Баннеры стоят
 * рядом со статьёй и не должны перетягивать взгляд с текста (правка владельца
 * 30.11): никаких тёмных и насыщенных заливок, теней и бликов; акцент — только
 * светлая кнопка `QUIET_CTA`.
 */
const BANNER =
  'flex h-[580px] flex-col overflow-hidden border border-[var(--color-lj-rule-soft)] bg-white text-[var(--color-lj-ink)]'
/** Приглушённый текст: --x-ink-2 на бумаге — 7.9:1 (WCAG AA, проверяется в design-tokens). */
const MUTED = 'text-[var(--x-ink-2)]'
const cardTitle = 'font-lj-display font-semibold text-[1.25rem] leading-[1.1] tracking-[-0.03em]'
const eyebrow = `font-lj-mono text-[length:var(--text-lj-mono-xs)] uppercase tracking-[0.08em] inline-flex items-center gap-2 ${MUTED}`

/**
 * Наборы и комбо → слайды карусели: опубликованное, без повторов (товар может
 * лежать в обеих категориях), в порядке «сначала наборы, потом комбо».
 */
export function toKitSlides(...lists: Product[][]): KitSlide[] {
  const seen = new Set<string>()
  const out: KitSlide[] = []
  for (const p of lists.flat()) {
    if (!p.isPublished || seen.has(p.slug)) continue
    seen.add(p.slug)
    out.push({
      id: p.id,
      slug: p.slug,
      name: p.name,
      priceRub: p.priceRub,
      compareAtPriceRub: p.compareAtPriceRub,
      stockStatus: p.stockStatus,
      images: [...p.images].sort((a, b) => a.sortOrder - b.sortOrder),
    })
  }
  return out
}

function KitsBanner({ kits }: { kits: KitSlide[] }) {
  return (
    <section aria-label="Наборы и комбо" data-sidebar-kits className={`${BANNER} p-5`}>
      <div className="mb-4 flex items-baseline justify-between gap-3">
        <p
          className={`${eyebrow} before:h-2 before:w-2 before:rounded-full before:bg-[var(--color-lj-brand)] before:content-['']`}
        >
          Наборы и комбо
        </p>
        <Link
          href="/categories/kits"
          className={`${MUTED} text-[0.8125rem] underline underline-offset-4 decoration-[var(--color-lj-rule)] hover:text-[var(--color-lj-brand-deep)]`}
        >
          Все наборы
        </Link>
      </div>
      <KitsCarousel kits={kits} />
    </section>
  )
}

function LearnBanner() {
  // Тексты — те же, что у слайда «обучающая платформа» на главной; яркую
  // подложку слайда здесь не берём — рядом со статьёй она слишком громкая.
  const slide = buildPromoSlides().find((s) => s.id === 'learn')!
  return (
    <a
      href={LEARN_URL}
      target="_blank"
      rel="noopener"
      data-sidebar-learn
      data-theme={LEARN_THEME}
      className={`${BANNER} group relative p-6`}
    >
      <p
        className={`${eyebrow} before:h-2 before:w-2 before:rounded-full before:bg-[var(--color-lj-brand)] before:content-['']`}
      >
        learn.ximi4ka.ru
      </p>
      <p className={`${cardTitle} mt-3`}>{slide.titleLines.join(' ')}</p>
      <p className={`${MUTED} mt-3 text-[0.875rem] leading-[1.5]`}>{slide.leadLines[0]}</p>
      <div className="mt-auto flex items-center justify-center bg-[var(--color-lj-cream-shade)] px-5 py-6">
        <div className="relative aspect-[1900/1133] w-full overflow-hidden rounded-[8px] border border-[var(--color-lj-rule-soft)] opacity-90 saturate-[0.8]">
          <Image
            src="/img/promo/learn-tablet-2.webp"
            alt=""
            fill
            sizes="(min-width: 1024px) 340px, 80vw"
            quality={65}
            loading="lazy"
            className="object-cover object-left-top"
          />
        </div>
      </div>
      <span
        className={`${QUIET_CTA} mt-5 inline-flex w-full items-center justify-center gap-2 rounded-full px-4 py-3 text-[0.9375rem] font-semibold`}
      >
        {slide.cta.label} <span aria-hidden="true">↗</span>
      </span>
    </a>
  )
}

function TelegramBanner() {
  return (
    <section aria-label="Telegram-канал" data-sidebar-telegram className={`${BANNER} relative p-6`}>
      {/* Значок на светлой подложке заполняет баннер до общей высоты; чисто декоративный. */}
      <div
        aria-hidden="true"
        className="flex flex-1 items-center justify-center bg-[var(--color-lj-cream-shade)]"
      >
        <span className="flex h-24 w-24 items-center justify-center rounded-full bg-[#e3f2fb]">
          <svg viewBox="0 0 24 24" className="h-11 w-11 -translate-x-0.5 fill-[#4a9ccc]">
            <path d="M21.9 4.3 18.7 19.4c-.2 1.1-.9 1.3-1.8.8l-4.9-3.6-2.4 2.3c-.3.3-.5.5-1 .5l.4-5 9.1-8.2c.4-.4-.1-.6-.6-.2L6.2 13.1 1.4 11.6c-1-.3-1.1-1 .2-1.5L20.5 2.8c.9-.3 1.6.2 1.4 1.5z" />
          </svg>
        </span>
      </div>
      <p className={`${eyebrow} mt-6`}>Telegram · @ximi4kapublic</p>
      <p className={`${cardTitle} mt-3`}>Наш телеграм-канал</p>
      <p className={`${MUTED} mt-2 text-[0.875rem] leading-[1.5]`}>
        Новости «Химички» — подпишитесь, чтобы не пропустить.
      </p>
      <a
        href={TELEGRAM_CHANNEL_URL}
        target="_blank"
        rel="noopener"
        className={`${QUIET_CTA} mt-5 inline-flex w-full items-center justify-center gap-2 rounded-full px-4 py-3 text-[0.9375rem] font-semibold`}
      >
        Подписаться
      </a>
    </section>
  )
}

/**
 * Правая колонка статьи (30% на lg+): наборы и комбо → обучающая платформа →
 * Telegram-канал. На lg+ один липкий слот, баннеры сменяются по мере чтения;
 * на телефоне идут списком после текста. Нет товаров — карусель пропадает,
 * смена идёт между оставшимися баннерами.
 */
export function ArticleSidebar({ kits }: { kits: KitSlide[] }) {
  const banners = [
    ...(kits.length > 0
      ? [{ label: 'Наборы и комбо', node: <KitsBanner key="kits" kits={kits} /> }]
      : []),
    { label: 'Обучающая платформа', node: <LearnBanner key="learn" /> },
    { label: 'Telegram-канал', node: <TelegramBanner key="tg" /> },
  ]
  return (
    <aside aria-label="Полезное от Химички" data-blog-sidebar>
      <SidebarBannerRotator labels={banners.map((b) => b.label)}>
        {banners.map((b) => b.node)}
      </SidebarBannerRotator>
    </aside>
  )
}
