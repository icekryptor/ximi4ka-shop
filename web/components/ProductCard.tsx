import { PreorderOldPrice } from '@/components/preorder/PreorderOldPrice'
import Image from 'next/image'
import { kitCutout } from '@/lib/kitCutouts'
import { Tilt } from '@/components/ui/Tilt'
import { productTheme } from '@/lib/productThemes'
import Link from 'next/link'
import type { Product, ProductImage } from '@ximi4ka-shop/shared'
import { Chip } from '@/components/ui/Chip'
import { StatBar } from '@/components/ui/StatBar'
import { SpecimenCard } from './ui/SpecimenCard'
import { CompactProductCard } from './catalog/CompactProductCard'
import { imageLoadingProps, type ImageLoading } from '@/lib/imageLoading'
import { SplitInstallmentLine } from '@/components/payments/SplitInstallmentLine'
import { WbPriceCompare } from '@/components/payments/WbPriceCompare'
import { DeliveryEtaChip } from '@/components/delivery/DeliveryEtaChip'
import { restockDelayDays } from '@ximi4ka-shop/shared/types/restock'
import { AddToCartButton } from '@/components/AddToCartButton'
import { HolidayTag } from '@/components/decor/HolidayTag'
import { hasHolidayTag, isKitOrCombo } from '@/lib/holidayTag'

interface Stats {
  reagents: number
  instruments: number
  reactions: number
}

interface Props {
  product: Product
  emphasisWord?: string
  stats: Stats
  statMaxes: Stats // per-stat-type max across all visible cards in a row
  chips?: string[]
  // Decoupled from product.images so the homepage hybrid (Task 11.5) can pair
  // a synthetic Product literal with DB-resolved images. Callers that have a
  // real DB Product can simply pass `images={product.images}`.
  images: ProductImage[]
  hoverFormula?: string
  // v3.5: увеличенная карточка (первая в категорийной сетке) — широкая
  // фото-плита вместо портретной. Только до десктопа (xl): там широкая плита
  // обрезала фото набора и выталкивала четвёртый набор во второй ряд.
  featured?: boolean
  // Плотность карточки. 'kit' (по умолчанию) — крупная фото-форвард карточка
  // набора с описанием/статами. 'compact' — плотная карточка реактива
  // /оборудования (мелкое фото, степпер + «В корзину»), делегируется в
  // CompactProductCard. Дефолт сохраняет существующее поведение — вызовы на
  // главной по типам не ломаются.
  density?: 'kit' | 'compact'
  // Как грузить фото: 'lazy' (по умолчанию) — ниже первого экрана; 'eager' —
  // виден в первом экране; 'priority' — главный кадр страницы (LCP). См.
  // lib/imageLoading.ts. Вторая картинка (подмена при наведении) всегда ленива.
  imageLoading?: ImageLoading
  // Строка «Сплит: 4 платежа по N ₽» под ценой — когда Сплит включён на сайте.
  splitInstallments?: boolean
}

// Ширина фото на телефоне — экран минус поля страницы (px-6 = 48px). С «100vw»
// браузер брал вариант 750 px для карточки в ~362 px (PSI mobile: −122 КиБ).
// quality 65 вместо 75 по умолчанию — на фото наборов разницы не видно (65 есть
// в images.qualities, next.config.ts).
const PHOTO_QUALITY = 65
const PHOTO_SIZES = '(max-width: 768px) calc(100vw - 48px), 33vw'
const PHOTO_SIZES_FEATURED = '(max-width: 768px) calc(100vw - 48px), (max-width: 1279px) 66vw, 25vw'

// Статы (реактивы / инструменты / реакции) и тэги набора пока скрыты — карточка
// без них заметно короче. Разметка оставлена: вернуть = поставить true.
const SHOW_KIT_STATS = false
const SHOW_KIT_CHIPS = false

export function ProductCard({
  product,
  emphasisWord,
  stats,
  statMaxes,
  chips = [],
  images,
  hoverFormula,
  featured = false,
  density = 'kit',
  imageLoading = 'lazy',
  splitInstallments = false,
}: Props) {
  // Компактная плотность — отдельная клиентская карточка со степпером.
  // Возврат до вычислений «kit»-разметки: у compact своя структура.
  if (density === 'compact') {
    return <CompactProductCard product={product} images={images} imageLoading={imageLoading} />
  }

  // Категорийные карточки пока не имеют реальных стат (TODO Task 4.4) —
  // нулевые бары выглядят сломанными, скрываем блок целиком.
  const hasStats = stats.reagents > 0 || stats.instruments > 0 || stats.reactions > 0
  const photoSizes = featured ? PHOTO_SIZES_FEATURED : PHOTO_SIZES

  const renderName = () => {
    if (!emphasisWord || !product.name.includes(emphasisWord)) return product.name
    const idx = product.name.indexOf(emphasisWord)
    return (
      <>
        {product.name.slice(0, idx)}
        <em className="text-[var(--color-lj-brand)]">{emphasisWord}</em>
        {product.name.slice(idx + emphasisWord.length)}
      </>
    )
  }

  const formattedPrice = product.priceRub.toLocaleString('ru-RU').replace(/,/g, ' ')

  // Guard against divide-by-zero when caller passes 0 maxes.
  const pct = (value: number, max: number) => (max > 0 ? Math.round((value / max) * 100) : 0)

  // Раскладка карточки набора: фото без фона по центру, выступает за верхний
  // край карточки, низ набора уходит под стекло. На стекле: название, описание
  // в три строки с пропадающей четвёртой и «Узнать подробнее», под ним цена и
  // доставка, внизу — «В корзину» и «Подробнее». Описание тянется (grow):
  // карточки в ряду одной высоты, лишнее место уходит под текст.
  // Фото без фона: первое фото из админки, если оно прозрачное (замена фото в
  // админке сразу видна в каталоге), иначе — статичный файл набора или комбо.
  // Наборы и комбо всегда стоят так, без белой рамки: у комбо без статичного
  // файла (оба «Запаса реактивов») берём фото из админки как есть.
  const cutout = images[0]?.transparent
    ? images[0].url
    : (kitCutout(product.slug) ?? (isKitOrCombo(product) ? images[0]?.url : undefined))
  const href = `/product/${product.slug}`
  // Синтетический товар главной (слаг не нашёлся в базе) в корзину класть
  // нельзя — у него нет настоящего id. Тогда основная кнопка ведёт на товар.
  const purchasable = !product.id.startsWith('synthetic-')

  return (
    // Отступ сцены сверху — место под выступающий набор: иначе он наезжает на
    // заголовок секции или на ряд выше.
    <Tilt sceneClassName={`h-full ${cutout ? 'pt-10 md:pt-12' : ''}`} className="h-full">
      <article
        data-theme={productTheme(product.slug)}
        className="group/pcard relative isolate flex h-full flex-col rounded-[var(--x-radius-lg)] p-2.5 md:p-3"
      >
        {/* Фон-аврора отдельным слоем: .x-aurora режет всё по краю (overflow:
            hidden), а набору нужно выйти за верх карточки. */}
        <div
          aria-hidden
          className="x-aurora x-aurora-calm pointer-events-none absolute inset-0 -z-10 rounded-[var(--x-radius-lg)]"
        />
        {/* Новогодний иней: виден только в сезон (html[data-new-year]). Лежит над
            фоном, но под набором и стеклом — набор стоит «в снегу». */}
        <div
          aria-hidden
          className="x-frost-layer pointer-events-none absolute inset-0 -z-10 rounded-[var(--x-radius-lg)]"
        />
        {/* Плашка «Новый год» — у наборов и комбо (lib/holidayTag.ts), только в
            сезон: показ решает html[data-new-year] в CSS. Над фото набора,
            которое выступает за верх карточки. */}
        {hasHolidayTag(product) ? (
          <HolidayTag className="absolute right-3 top-3 z-20 md:right-4 md:top-4" />
        ) : null}
        {!cutout && images.length === 0 ? (
          <SpecimenCard sku={product.sku ?? product.slug} size="card" className="border-0" />
        ) : (
          <Link
            href={href}
            className={`relative z-0 mx-auto block w-full ${cutout ? '-mt-12 md:-mt-16' : ''}`}
          >
            {/* Фото без фона лежит прямо на плитке карточки; обычное — в белой
                рамке со срезанными углами. При наведении картинка не меняется. */}
            <div
              className={`relative ${featured ? 'aspect-[16/10] xl:aspect-square' : 'aspect-square'} ${
                cutout ? '' : 'x-cut bg-white overflow-hidden'
              }`}
            >
              <Image
                src={cutout ?? images[0].url}
                alt={images[0]?.alt ?? product.name}
                fill
                sizes={photoSizes}
                quality={PHOTO_QUALITY}
                {...imageLoadingProps(imageLoading)}
                className={`transition-transform duration-500 group-hover/pcard:scale-[1.04] ${
                  cutout
                    ? 'object-contain drop-shadow-[0_18px_22px_var(--theme-glow)]'
                    : 'object-cover'
                }`}
              />
              {hoverFormula && (
                <div className="absolute bottom-3.5 left-3.5 z-10 font-lj-mono text-[length:var(--text-lj-mono-xs)] tracking-[0.04em] text-[var(--color-lj-ink)] bg-[var(--color-lj-cream)] px-2.5 py-1.5 border border-[var(--color-lj-ink)] opacity-0 translate-y-2 transition-[opacity,transform] duration-500 group-hover/pcard:opacity-100 group-hover/pcard:translate-y-0">
                  {hoverFormula}
                </div>
              )}
            </div>
          </Link>
        )}

        <div
          className={`x-glass x-glass-frost relative z-10 flex grow flex-col gap-4 @container rounded-[var(--x-radius-md)] p-4 ${
            cutout ? '-mt-[14%]' : 'mt-2.5'
          }`}
        >
          {/* Кегль не шире 12% карточки: в ряду из четырёх «Электрохимичка» иначе
              вылезает за стекло, а переносы ломают «Мини-Химичку». */}
          <h3 className="font-lj-display text-[1.875rem] leading-[1.2] tracking-[-0.035em] md:text-[min(2.25rem,12cqi)] md:leading-[1.1] md:tracking-[-0.03em] font-semibold">
            <Link href={href}>{renderName()}</Link>
          </h3>

          {SHOW_KIT_STATS && hasStats && (
            <ul className="list-none p-0 m-0 flex flex-col gap-2 border-t border-[var(--color-lj-rule)] pt-4 md:pt-5">
              <StatBar
                index="01"
                label="реактивов"
                value={stats.reagents}
                fillPercent={pct(stats.reagents, statMaxes.reagents)}
              />
              <StatBar
                index="02"
                label="инструментов"
                value={stats.instruments}
                fillPercent={pct(stats.instruments, statMaxes.instruments)}
              />
              <StatBar
                index="03"
                label="реакций"
                value={stats.reactions}
                fillPercent={pct(stats.reactions, statMaxes.reactions)}
              />
            </ul>
          )}

          {SHOW_KIT_CHIPS && chips.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {chips.map((c, i) => (
                <Chip key={i}>{c}</Chip>
              ))}
            </div>
          )}

          {product.shortDescription && (
            <div className="flex grow flex-col items-start gap-2">
              {/* Не выше четырёх строк: три читаются целиком, четвёртая растворяется.
                  Стопы маски отсчитаны от верха в em, поэтому короткий текст
                  (до трёх строк) маска не задевает. */}
              <p
                data-testid="kit-description"
                className="max-h-[5.8em] overflow-hidden text-[0.9375rem] leading-[1.45] text-[var(--color-lj-ink)] opacity-72 [mask-image:linear-gradient(to_bottom,#000_4.35em,transparent_5.8em)]"
              >
                {product.shortDescription}
              </p>
              <Link
                href={href}
                className="font-lj-mono text-[length:var(--text-lj-mono-sm)] uppercase tracking-[0.03em] text-[var(--color-lj-brand-deep)] underline decoration-1 underline-offset-4 hover:no-underline"
              >
                Узнать подробнее
              </Link>
            </div>
          )}

          {/* Цена и доставка — под описанием. mt-auto держит блок у кнопок,
              даже если описания нет. */}
          <div className="mt-auto flex flex-col gap-2.5 border-t border-[var(--color-lj-rule)] pt-4">
            {/* Цена и чип сравнения с WB — в одну строку. */}
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="flex items-baseline gap-1 whitespace-nowrap">
                <span className="font-lj-mazzard font-light text-4xl leading-none">
                  {formattedPrice}
                </span>
                <span className="font-lj-mono text-base opacity-70">₽</span>
              </span>
              <PreorderOldPrice
                priceRub={product.priceRub}
                compareAtPriceRub={product.compareAtPriceRub}
              />
              <WbPriceCompare slug={product.slug} priceRub={product.priceRub} />
            </div>
            {splitInstallments && <SplitInstallmentLine priceRub={product.priceRub} />}
            {/* Срок обещаем только тому, что можно отправить сейчас. */}
            {product.stockStatus === 'in_stock' && (
              <DeliveryEtaChip delayDays={restockDelayDays([product.slug])} />
            )}
          </div>

          {/* «В корзину» — 65% ширины, «Подробнее» — 35%. На узком стекле (четыре
              в ряд около 1024px) в 35% «Подробнее» не влезает — кнопки в столбик. */}
          <div className="grid grid-cols-[13fr_7fr] items-stretch gap-2.5 @max-[16rem]:grid-cols-1">
            {purchasable ? (
              <AddToCartButton product={{ ...product, images }} card />
            ) : (
              <Link href={href} className="lj-btn x-btn lj-btn-primary grow px-3 py-2.5">
                В корзину
              </Link>
            )}
            <Link href={href} className="lj-btn x-btn lj-btn-white min-w-0 px-2 py-2.5">
              Подробнее
            </Link>
          </div>
        </div>
      </article>
    </Tilt>
  )
}
