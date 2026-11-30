import Image from 'next/image'
import Link from 'next/link'
import type { Product } from '@ximi4ka-shop/shared'
import { LEARN_URL, buildPromoSlides } from '@/lib/promoSlides'
import { TELEGRAM_CHANNEL_URL } from '@/lib/contacts'
import { KitsCarousel, type KitSlide } from './KitsCarousel'
import { SidebarBannerRotator } from './SidebarBannerRotator'

/** Общий размер баннеров сайдбара: все три одной высоты (решение владельца). */
const BANNER = 'flex h-[580px] flex-col overflow-hidden'
const cardTitle = 'font-lj-display font-[900] text-[1.5rem] leading-[1.02] tracking-[-0.035em]'
const eyebrow =
  'font-lj-mono text-[length:var(--text-lj-mono-xs)] uppercase tracking-[0.08em] inline-flex items-center gap-2'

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
    <section
      aria-label="Наборы и комбо"
      data-sidebar-kits
      className={`${BANNER} border border-[var(--color-lj-rule)] bg-white p-5`}
    >
      <div className="mb-4 flex items-baseline justify-between gap-3">
        <p
          className={`${eyebrow} before:h-2 before:w-2 before:rounded-full before:bg-[var(--color-lj-brand)] before:content-['']`}
        >
          Наборы и комбо
        </p>
        <Link
          href="/categories/kits"
          className="text-[0.8125rem] underline underline-offset-4 decoration-[var(--color-lj-rule)] hover:text-[var(--color-lj-brand-deep)]"
        >
          Все наборы
        </Link>
      </div>
      <KitsCarousel kits={kits} />
    </section>
  )
}

function LearnBanner() {
  // Тексты и подложка — те же, что у слайда «обучающая платформа» на главной.
  const slide = buildPromoSlides().find((s) => s.id === 'learn')!
  return (
    <a
      href={LEARN_URL}
      target="_blank"
      rel="noopener"
      data-sidebar-learn
      className={`${BANNER} group relative p-6 pb-0 text-[var(--color-lj-on-bright)]`}
      style={{ background: slide.background }}
    >
      <p className={`${eyebrow} opacity-80`}>learn.ximi4ka.ru</p>
      <p className={`${cardTitle} mt-3`}>{slide.titleLines.join(' ')}</p>
      <p className="mt-3 text-[0.875rem] leading-[1.45] text-[var(--color-lj-on-bright-mute)]">
        {slide.leadLines[0]}
      </p>
      <span className="mt-5 inline-flex w-fit items-center gap-2 rounded-full bg-white px-4 py-2 text-[0.875rem] font-semibold text-[var(--color-lj-ink)] transition-transform group-hover:translate-x-0.5 motion-reduce:transition-none">
        {slide.cta.label} <span aria-hidden="true">↗</span>
      </span>
      <div className="relative mt-auto -mr-6 ml-6 aspect-[1900/1133] -rotate-[6deg] translate-y-4 overflow-hidden rounded-t-[12px] border-[3px] border-b-0 border-black/80 shadow-[0_10px_30px_rgba(0,0,0,0.35)]">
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
    </a>
  )
}

function TelegramBanner() {
  return (
    <section
      aria-label="Telegram-канал"
      data-sidebar-telegram
      className={`${BANNER} relative bg-[var(--color-lj-ink)] p-6 text-[var(--color-lj-bone)]`}
    >
      {/* Крупный значок — заполняет баннер до общей высоты, чисто декоративно. */}
      <div aria-hidden="true" className="flex flex-1 items-center justify-center">
        <span className="flex h-40 w-40 items-center justify-center rounded-full bg-[#2aabee] shadow-[0_0_0_18px_rgba(42,171,238,0.12),0_0_0_40px_rgba(42,171,238,0.06)]">
          <svg viewBox="0 0 24 24" className="h-20 w-20 -translate-x-1 fill-white">
            <path d="M21.9 4.3 18.7 19.4c-.2 1.1-.9 1.3-1.8.8l-4.9-3.6-2.4 2.3c-.3.3-.5.5-1 .5l.4-5 9.1-8.2c.4-.4-.1-.6-.6-.2L6.2 13.1 1.4 11.6c-1-.3-1.1-1 .2-1.5L20.5 2.8c.9-.3 1.6.2 1.4 1.5z" />
          </svg>
        </span>
      </div>
      <p className={`${eyebrow} opacity-70`}>Telegram · @ximi4kapublic</p>
      <p className={`${cardTitle} mt-3`}>Наш телеграм-канал</p>
      <p className="mt-2 text-[0.875rem] leading-[1.45] text-[var(--color-lj-bone-mute)]">
        Новости «Химички» — подпишитесь, чтобы не пропустить.
      </p>
      <a
        href={TELEGRAM_CHANNEL_URL}
        target="_blank"
        rel="noopener"
        className="mt-5 inline-flex w-full items-center justify-center gap-2 rounded-full bg-[#2aabee] px-4 py-3 text-[0.9375rem] font-semibold text-white transition-colors hover:bg-[#1e96d1] motion-reduce:transition-none"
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
