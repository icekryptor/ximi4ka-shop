import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import {
  getPage,
  getPublishedProduct,
  getPublicSettings,
  listCategories,
  listProductsByCategory,
  listPublishedProducts,
  type PublicSettings,
} from '@/lib/api'
import type { Block, Page, Product, ProductCategory } from '@ximi4ka-shop/shared'
import { ProductCard } from '@/components/ProductCard'
import { BlockRenderer } from '@/components/blocks/BlockRenderer'
import { JsonLd } from '@/components/seo/JsonLd'
import { buildMetadata, DEFAULT_HOME_TITLE, DEFAULT_SITE_DESCRIPTION } from '@/lib/metadata'
import { itemListJsonLd } from '@/lib/jsonLd'
import { LabSection } from '@/components/ui/LabSection'
import { WholesaleHomeSection } from '@/components/wholesale/WholesaleHomeSection'
import { Ticker } from '@/components/ui'
import { Hero, PreFooterCta, Manifesto } from '@/components/marketing'
import { CategoryTileLJ } from '@/components/marketing/CategoryTileLJ'
import { HowItWorksStepLJ } from '@/components/marketing/HowItWorksStepLJ'
import { OrderProcessSection } from '@/components/marketing/OrderProcessSection'
import { orderProcessPath } from '@/lib/orderProcess'
import { TestimonialQuoteLJ } from '@/components/marketing/TestimonialQuoteLJ'
import { buildPromoSlides } from '@/lib/promoSlides'
import { isNewYearDecorOn } from '@/lib/newYearDecor'
import { DEFAULT_LOCALE, isLocale, pickField, type Locale } from '@/lib/i18n'

export const revalidate = 60

// v3 Lab Journal — hardcoded catalog of 3 flagship sets. Marketing decoration
// (stats, hover formulas, chips) lives here; each `slug` resolves to
// a real DB product at request time so the cards render real product photos.
// The drift unit test (page.test.tsx) catches any slug here that doesn't
// exist in the DB. `export` is required for that test; `as const` keeps the
// entries readonly literals.
// NOTE: `name`, `shortDescription`, and `priceRub` here are FALLBACK-ONLY
// values used by the synthetic Product literal when a slug doesn't resolve
// in the DB (drift / outage). In normal operation the DB-resolved product's
// fields win — editing these strings will NOT change what renders on the
// homepage. To change the displayed name/price/blurb, edit the DB product.
export const SITE_CATALOG = [
  {
    sku: 'X-30',
    slug: 'himichka-30',
    name: 'Химичка 3.0',
    shortDescription:
      'Флагман: настоящая лаборатория у вас дома. От реакций меди до выращивания кристаллов.',
    priceRub: 3190,
    emphasisWord: 'Химичка',
    hoverFormula: 'Cu + 2 AgNO₃ → Cu(NO₃)₂ + 2 Ag↓',
    chips: ['по методичке', 'ярко', '14+'],
    stats: { reagents: 18, instruments: 12, reactions: 161 },
  },
  {
    sku: 'X-MINI',
    slug: 'mini-himichka',
    name: 'Мини-Химичка',
    shortDescription:
      'Те же 17 реактивов, что в Химичке 3.0, плюс фенолфталеин — в компактной коробке. Внутри две пробирки, ложка-шпатель и пипетка Пастера, методичка электронная, общая с Химичкой 3.0.',
    priceRub: 1699,
    emphasisWord: 'Мини-',
    hoverFormula: 'Pocket lab · 18 реактивов',
    chips: ['подарок', '14+'],
    stats: { reagents: 18, instruments: 4, reactions: 161 },
  },
  {
    sku: 'X-EL',
    slug: 'elektrohimichka',
    name: 'Электрохимичка',
    shortDescription:
      'Опыты с током: электролиз растворов, ОВР и процессы на электродах. Внутри 13 реактивов, блок питания и батарейки, графитовые стержни, провода с зажимами, очки, перчатки и Электрометодичка.',
    priceRub: 3190,
    emphasisWord: 'Электро',
    hoverFormula: '2 H₂O → 2 H₂↑ + O₂↑',
    chips: ['ток', 'гальваника', '14+'],
    stats: { reagents: 14, instruments: 20, reactions: 74 },
  },
  {
    sku: 'X-OGE',
    slug: 'bolshoi-nabor-dlya-oge',
    name: 'Химичка ОГЭ',
    shortDescription:
      'Для подготовки к заданию 23 ОГЭ по химии: 29 реактивов и 2 индикатора, штатив и пробирки, бумажная методичка на 110+ реакций и месяц доступа к модулю ОГЭ на учебной платформе.',
    priceRub: 3590,
    emphasisWord: 'ОГЭ',
    hoverFormula: 'CuSO₄ + Fe → FeSO₄ + Cu↓',
    chips: ['ОГЭ', 'методичка', '9 класс'],
    stats: { reagents: 29, instruments: 5, reactions: 110 },
  },
] as const

// Per-stat-type max across the whole catalog row, so each card's bars tell a
// comparative story (e.g. Электрохимичка's instruments=20 fills 100%, while
// Химичка 3.0's instruments=12 fills ~60% of the same scale). Считается из
// каталога, чтобы новая карточка не ломала шкалы ручной правкой констант.
export const SITE_CATALOG_STAT_MAXES = {
  reagents: Math.max(...SITE_CATALOG.map((e) => e.stats.reagents)),
  instruments: Math.max(...SITE_CATALOG.map((e) => e.stats.instruments)),
  reactions: Math.max(...SITE_CATALOG.map((e) => e.stats.reactions)),
}

// generateStaticParams по локалям здесь не нужен: образ собирается без доступа
// к api (buildkit не пускает шаги сборки в docker-сеть), поэтому пререндер
// запёк бы в образ пустую страницу и отдавал её до конца окна revalidate.
// Без него страница рендерится по первому запросу — уже с данными — и дальше
// живёт в ISR-кеше те же 60 секунд.
interface Props {
  params: Promise<{ locale: string }>
}

interface FetchResult {
  page: Page | null
  products: Product[]
  settings: PublicSettings | null
  categories: ProductCategory[]
  combos: Product[]
}

// Категория комбо (наборы вместе, запасы реактивов) — блок под «Готовыми наборами».
// Состав и порядок — из админки: какие товары лежат в категории и их sortOrder.
const COMBO_CATEGORY_SLUG = 'combo'
const COMBO_HOME_LIMIT = 8

async function fetchHome(): Promise<FetchResult> {
  const [pageRes, productsRes, settingsRes, categoriesRes, combosRes] = await Promise.allSettled([
    getPage('home'),
    listPublishedProducts({ limit: 8 }),
    getPublicSettings(),
    listCategories({ limit: 100 }),
    listProductsByCategory(COMBO_CATEGORY_SLUG, { limit: COMBO_HOME_LIMIT }),
  ])
  return {
    page: pageRes.status === 'fulfilled' ? pageRes.value : null,
    products: productsRes.status === 'fulfilled' && productsRes.value ? productsRes.value.data : [],
    settings: settingsRes.status === 'fulfilled' ? settingsRes.value : null,
    categories:
      categoriesRes.status === 'fulfilled' && categoriesRes.value ? categoriesRes.value.data : [],
    combos: combosRes.status === 'fulfilled' && combosRes.value ? combosRes.value.data : [],
  }
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale: rawLocale } = await params
  if (!isLocale(rawLocale)) notFound()
  const locale = rawLocale
  const home = await getPage('home').catch(() => null)
  const metaTitle = pickField<string>(
    home as unknown as Record<string, unknown>,
    'metaTitle',
    locale,
  )
  const metaDescription = pickField<string>(
    home as unknown as Record<string, unknown>,
    'metaDescription',
    locale,
  )
  return buildMetadata({
    // title CMS-страницы `home` — служебное «Главная», в выдачу его не отдаём:
    // без своего metaTitle у главной остаётся осмысленный дефолт с брендом.
    title: DEFAULT_HOME_TITLE,
    description: DEFAULT_SITE_DESCRIPTION,
    metaTitle,
    metaDescription,
    ogImage: home?.ogImage ?? null,
    canonicalUrl: home?.canonicalUrl ?? null,
    noindex: home?.noindex ?? false,
    pathname: locale === DEFAULT_LOCALE ? '/' : `/${locale}`,
    type: 'website',
    locale,
  })
}

// Факты для чёрной бегущей строки над hero — тексты и цифры по макету Figma (17:234).
const FACTS_TICKER = [
  '161 опыт',
  '62 реактива',
  'доставка СДЭК',
  'с 14 лет',
  '4,9 из 5 на WB и Ozon',
  '30 000+ покупателей',
]

export default async function HomePage({ params }: Props) {
  const { locale: rawLocale } = await params
  if (!isLocale(rawLocale)) notFound()
  const locale: Locale = rawLocale
  const { page, products, settings, categories, combos } = await fetchHome()

  // Слайды hero зашиты в код (web/lib/promoSlides.ts): это акционные плашки,
  // а не CMS-контент.

  const blocks = (pickField<unknown[]>(
    page as unknown as Record<string, unknown>,
    'blocks',
    locale,
  ) ??
    page?.blocks ??
    []) as unknown[]

  const allBlocks = blocks as Block[]
  const faqBlocks = allBlocks.filter((b) => b && (b as Block).type === 'faq')
  const otherBlocks = allBlocks.filter((b) => b && (b as Block).type !== 'faq')

  // Только настоящие отзывы из настроек: заглушек нет (правило 6 docs/seo/WORKFLOW.md).
  const testimonials = settings?.testimonials ?? []
  // «Сплит: 4 платежа» под ценой наборов — когда Сплит включён на сайте.
  const splitOn = Boolean(settings?.yandexPay?.split)

  // Первые пять категорий — ряд из пяти плиток на десктопе; полный список — на /categories.
  const featuredCategories = categories.slice(0, 5)

  // Hybrid resolution: SITE_CATALOG keeps the marketing decoration (stats,
  // chips, hover formulas) in code, but each flagship slug resolves to
  // a DB product at request time so the cards render real product photos. If
  // a slug doesn't resolve (drift), we log + render the SpecimenCard fallback
  // via empty images[]. The unit test (page.test.tsx) catches drift at CI
  // time so prod shouldn't see this branch — but we degrade gracefully if it
  // does. (locale-aware fetch will land when the public products endpoint
  // gains per-locale resolution; for now getPublishedProduct ignores it.)
  const flagships = await Promise.all(
    SITE_CATALOG.map(async (entry) => {
      const dbProduct = await getPublishedProduct(entry.slug).catch(() => null)
      if (!dbProduct) {
        console.warn(`[SITE_CATALOG] Slug not found in DB: ${entry.slug}`)
      }
      return { ...entry, dbProduct }
    }),
  )

  // В новогодний сезон первым идёт слайд распродажи (выключается вместе с декором).
  const newYear = isNewYearDecorOn()
  const promoSlides = buildPromoSlides({ newYearSale: newYear })

  return (
    <>
      {products.length > 0 ? <JsonLd data={itemListJsonLd(products)} /> : null}

      {/* Маркиз-тикер фактов — чёрный и над hero, как в макете (17:234);
          в новогодний сезон — морозный сине-фиолетовый. */}
      <Ticker items={FACTS_TICKER} surface={newYear ? 'frost' : 'ink'} />

      {/* 1. Hero — промо-слайдер из трёх баннеров, по макету Figma (баннеры, 144:4627…) */}
      <Hero title="ХИМИЧКА" subtitle="Наборы для опытов" slides={promoSlides} />

      {/* 2. v3 Catalog — ряд из четырёх наборов одной высоты, ровно по верхнему
          краю: кнопки у всех карточек на одной линии. */}
      <section className="px-6 py-32 relative">
        <div className="max-w-[var(--max-lj-content)] mx-auto">
          <div className="flex justify-between items-end mb-24 gap-8 flex-wrap">
            <div>
              <h2 className="font-lj-display text-[clamp(1.5rem,8vw,2.5rem)] sm:text-[clamp(2.5rem,5vw,4.75rem)] whitespace-nowrap leading-[0.92] tracking-[-0.045em] font-semibold">
                Готовые <em className="text-[var(--color-lj-brand)]">наборы</em>
              </h2>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-8">
            {flagships.map((entry) => {
              // Synthetic Product fallback when slug doesn't resolve in DB.
              // Should be unreachable in prod (drift test catches misses at
              // CI), but we degrade gracefully here so the page still renders.
              const product: Product = entry.dbProduct ?? {
                id: `synthetic-${entry.slug}`,
                slug: entry.slug,
                sku: entry.sku,
                name: entry.name,
                shortDescription: entry.shortDescription,
                longDescriptionBlocks: [],
                priceRub: entry.priceRub,
                compareAtPriceRub: null,
                stockStatus: 'in_stock',
                isPublished: true,
                sortOrder: 0,
                metaTitle: null,
                metaDescription: null,
                ogImage: null,
                canonicalUrl: null,
                noindex: false,
                translations: {},
                images: [],
                createdAt: '',
                updatedAt: '',
              }
              return (
                <div key={entry.slug} className="h-full">
                  <ProductCard
                    product={product}
                    emphasisWord={entry.emphasisWord}
                    hoverFormula={entry.hoverFormula}
                    chips={[...entry.chips]}
                    stats={entry.stats}
                    statMaxes={SITE_CATALOG_STAT_MAXES}
                    images={entry.dbProduct?.images ?? []}
                    splitInstallments={splitOn}
                  />
                </div>
              )
            })}
          </div>
        </div>
      </section>

      {/* 2а. Комбо (LAB CREAM) — продолжение витрины наборов; без комбо блока нет */}
      {combos.length > 0 && (
        <section id="combo" aria-labelledby="combo-heading" className="px-6 pb-32 relative">
          <div className="max-w-[var(--max-lj-content)] mx-auto">
            <div className="flex justify-between items-end mb-16 gap-x-8 gap-y-4 flex-wrap">
              <h2
                id="combo-heading"
                className="font-lj-display text-[clamp(1.5rem,8vw,2.5rem)] sm:text-[clamp(2.5rem,5vw,4.75rem)] leading-[0.92] tracking-[-0.045em] font-semibold"
              >
                <em className="text-[var(--color-lj-brand)]">Комбо</em>
              </h2>
              <Link
                href={`/categories/${COMBO_CATEGORY_SLUG}`}
                className="font-lj-mono text-[length:var(--text-lj-mono-sm)] uppercase tracking-[0.03em] opacity-70 hover:opacity-100 hover:text-[var(--color-lj-brand-deep)] transition-opacity"
              >
                Все комбо →
              </Link>
            </div>

            {/* Сетка как у наборов в каталоге: 4 в ряд с 1280px. */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-8">
              {combos.map((p) => (
                <ProductCard
                  key={p.id}
                  product={p}
                  stats={{ reagents: 0, instruments: 0, reactions: 0 }}
                  statMaxes={{ reagents: 1, instruments: 1, reactions: 1 }}
                  images={p.images}
                  splitInstallments={splitOn}
                />
              ))}
            </div>
          </div>
        </section>
      )}

      {/* 3. Manifesto (DARK) */}
      <Manifesto
        statementParts={[
          { text: 'В коробке — настоящая ' },
          { text: 'химия', emphasis: true },
          { text: '.' },
        ]}
        body="Каждый набор — запечатанный комплект: реагенты, лабораторная посуда, протокол к каждому опыту. Никаких «представьте, что произойдёт» — вы смешиваете, смотрите на реакцию и записываете вывод."
      />

      {/* 4. Каталог по интересам (LAB CREAM) — v3 LJ tiles with molecule motifs */}
      <LabSection variant="cream" className="px-6 py-32">
        <div className="max-w-[var(--max-lj-content)] mx-auto">
          <h2 className="font-lj-display text-[clamp(2.5rem,5vw,4.5rem)] leading-[0.92] tracking-[-0.045em] mb-16 font-semibold">
            Каталог по
            <br />
            <em className="text-[var(--color-lj-brand)]">интересам</em>
          </h2>
          {featuredCategories.length > 0 ? (
            <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 lg:gap-5">
              {featuredCategories.map((cat) => (
                <CategoryTileLJ
                  key={cat.id}
                  category={cat}
                  compact
                  // TODO(productCount): public /api/public/categories does not
                  // currently return productCount. Stage 8.C.2 (categories
                  // rewrite) will plumb the count through; for now show 0.
                  productCount={(cat as { productCount?: number }).productCount ?? 0}
                />
              ))}
            </div>
          ) : (
            <p className="text-center text-[var(--color-lj-ink)] opacity-65">
              Категории появятся скоро
            </p>
          )}
        </div>
      </LabSection>

      {/* 5. Как это работает (DARK INK) — v3 LJ NumberCell steps */}
      <LabSection variant="ink" id="how-it-works" className="px-6 py-32 relative">
        <div className="max-w-[var(--max-lj-narrow)] mx-auto relative z-[2]">
          <h2 className="font-lj-display text-[clamp(2rem,4vw,3.5rem)] leading-[1.0] tracking-[-0.04em] mb-16 max-w-[20ch] font-semibold">
            От заказа до <em className="text-[var(--color-lj-brand)]">опыта</em> — три шага
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            <HowItWorksStepLJ
              index={1}
              verb="ВЫБРАТЬ"
              title="Выберите набор"
              body="Подберите набор под задачу: первые опыты, подготовка к ОГЭ или электрохимия. Для каждого указано, что понадобится дома."
            />
            <HowItWorksStepLJ
              index={2}
              verb="СОБРАТЬ"
              title="Распакуйте и проведите"
              body="Внутри — все необходимые реактивы и понятная инструкция. Работайте по ней, в защитных очках и перчатках."
            />
            <HowItWorksStepLJ
              index={3}
              verb="ВЕСТИ"
              title="Получите знания"
              body="Каждый набор сопровождается методическими материалами — учитесь думать как учёные."
            />
          </div>
        </div>
      </LabSection>

      {/* 5а. Заказ и доставка (LAB CREAM) — шаги, условия по странам, сроки СДЭК */}
      <OrderProcessSection href={orderProcessPath(locale)} />

      {/* 5б. Оптом (LAB CREAM) — тот же блок заказа, что на /opt */}
      <WholesaleHomeSection href={locale === DEFAULT_LOCALE ? '/opt' : `/${locale}/opt`} />

      {/* 6. Отзывы покупателей (LAB CREAM) — v3 LJ lab-citation quotes; без отзывов блока нет */}
      {testimonials.length > 0 && (
        <LabSection variant="cream" className="px-6 py-32">
          <div className="max-w-[var(--max-lj-content)] mx-auto">
            <h2 className="font-lj-display text-[clamp(2.5rem,5vw,4.5rem)] leading-[0.92] tracking-[-0.045em] mb-16 font-semibold">
              Отзывы
              <br />
              <em className="text-[var(--color-lj-brand)]">покупателей</em>
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-12">
              {testimonials.slice(0, 3).map((t, i) => {
                // PublicTestimonial has shape { quote, author, location, rating? }.
                // Map to TestimonialQuoteLJ's { body, author, meta[] } —
                // location goes into the citation meta line.
                const meta = [t.location].filter(Boolean) as string[]
                return (
                  <TestimonialQuoteLJ
                    key={`${t.author}-${i}`}
                    body={t.quote}
                    author={t.author.toUpperCase()}
                    meta={meta}
                  />
                )
              })}
            </div>
          </div>
        </LabSection>
      )}

      {/* 7. Частые вопросы (LAB CREAM) — v3 LabSection wrapper */}
      {faqBlocks.length > 0 && (
        <LabSection variant="cream" className="px-6 py-32" id="faq">
          <div className="max-w-[var(--max-lj-narrow)] mx-auto">
            <h2 className="font-lj-display text-[clamp(2rem,4vw,3rem)] leading-[1.05] tracking-[-0.035em] mb-12 max-w-[20ch] font-semibold">
              Частые <em className="text-[var(--color-lj-brand)]">вопросы</em>
            </h2>
            <BlockRenderer blocks={faqBlocks} />
          </div>
        </LabSection>
      )}

      {/* 8. Other CMS blocks (LAB CREAM) — v3 LabSection wrapper.
          Основной сюжет — вводный абзац «Ximi4ka — наборы для…»: он нужен и людям, и
          поисковикам, поэтому стоит аккуратным центрированным лидом, а не левым
          «сиротой». Призыв «Открыть каталог» уже есть в PreFooterCta ниже. */}
      {otherBlocks.length > 0 && (
        <LabSection variant="cream" className="px-6 py-16">
          <div className="max-w-[var(--max-lj-narrow)] mx-auto text-center [&_[data-block=paragraph]]:mx-auto [&_[data-block=paragraph]]:text-[1.125rem] [&_[data-block=paragraph]]:max-w-[52ch] [&_[data-block=paragraph]]:[--lj-prose-color:color-mix(in_srgb,var(--color-lj-ink)_78%,transparent)]">
            <BlockRenderer blocks={otherBlocks} />
          </div>
        </LabSection>
      )}

      {/* 9. Pre-footer (DARK) */}
      <PreFooterCta
        title="Готовы начать эксперимент?"
        lead="Начните с любого набора — все инструкции и материалы внутри."
        cta={{ label: 'Открыть каталог', href: '/categories' }}
      />
    </>
  )
}
