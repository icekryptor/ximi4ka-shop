import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { Breadcrumbs } from '@/components/Breadcrumbs'
import { ProductCard } from '@/components/ProductCard'
import { LabSection } from '@/components/ui/LabSection'
import { CatalogPromoBanner } from '@/components/catalog/CatalogPromoBanner'
import { CatalogGroupSection } from '@/components/catalog/CatalogGroupSection'
import { CompactProductRow } from '@/components/catalog/CompactProductRow'
import { PreFooterCta } from '@/components/marketing'
import { JsonLd } from '@/components/seo/JsonLd'
import { buildMetadata } from '@/lib/metadata'
import { breadcrumbJsonLd, itemListJsonLd, type BreadcrumbItem } from '@/lib/jsonLd'
import { fetchCatalog, densityForSlug, hasViewToggle } from '@/lib/catalogApi'
import { fetchSplitAvailable } from '@/lib/splitInstallments'
import { firstScreenCardLoading } from '@/lib/imageLoading'
import { DEFAULT_LOCALE, SUPPORTED_LOCALES, isLocale, type Locale } from '@/lib/i18n'
import { EAEU_GUIDE_ID, orderProcessPath } from '@/lib/orderProcess'
import { SHIPPING_RULES } from '@/lib/checkout'
import { formatRub } from '@/lib/stockLabel'
import { activePreorder, formatDayMonth } from '@ximi4ka-shop/shared/types/restock'
import { CIS_DELIVERY_RULES } from '@ximi4ka-shop/shared/types/cis'

export const revalidate = 60

// generateStaticParams по локалям здесь не нужен: образ собирается без доступа
// к api (buildkit не пускает шаги сборки в docker-сеть), поэтому пререндер
// запёк бы в образ пустую страницу и отдавал её до конца окна revalidate.
// Без него страница рендерится по первому запросу — уже с данными — и дальше
// живёт в ISR-кеше те же 60 секунд.
interface Props {
  params: Promise<{ locale: string }>
}

function pathForLocale(locale: Locale): string {
  return locale === DEFAULT_LOCALE ? '/catalog' : `/${locale}/catalog`
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale: rawLocale } = await params
  if (!isLocale(rawLocale)) notFound()
  const locale: Locale = rawLocale
  const alternatesByLocale = Object.fromEntries(
    SUPPORTED_LOCALES.map((loc) => [loc, pathForLocale(loc)]),
  ) as Record<Locale, string>
  return buildMetadata({
    title: 'Каталог наборов, реактивов и оборудования — Химичка',
    metaDescription:
      'Все наборы для химических опытов, реактивы и лабораторное оборудование Ximi4ka в одном каталоге.',
    pathname: pathForLocale(locale),
    type: 'website',
    locale,
    alternatesByLocale,
  })
}

export default async function CatalogPage({ params }: Props) {
  const preorder = activePreorder()
  const { locale: rawLocale } = await params
  if (!isLocale(rawLocale)) notFound()
  const locale: Locale = rawLocale

  const [{ groups, totalProducts }, splitOn] = await Promise.all([
    fetchCatalog(),
    fetchSplitAvailable(),
  ])

  const homePath = locale === DEFAULT_LOCALE ? '/' : `/${locale}`
  const catalogPath = pathForLocale(locale)
  const crumbs: BreadcrumbItem[] = [
    { name: 'Главная', href: homePath },
    { name: 'Каталог', href: catalogPath },
  ]
  const categoryPath = (slug: string) =>
    locale === DEFAULT_LOCALE ? `/categories/${slug}` : `/${locale}/categories/${slug}`

  return (
    <>
      <JsonLd data={breadcrumbJsonLd(crumbs)} />
      {/* Все товары каталога списком — в порядке групп на странице. */}
      {groups.length > 0 && <JsonLd data={itemListJsonLd(groups.flatMap((g) => g.products))} />}

      {/* Хлебные крошки */}
      <Breadcrumbs items={crumbs} variant="catalog" />

      {/* Витрина каталога (LAB CREAM) */}
      <LabSection variant="cream" className="px-6 pt-12 pb-24">
        <div className="max-w-[var(--max-lj-content)] mx-auto">
          {/* В макете страница открывается сразу промо-баннером, видимого
              заголовка нет — h1 остаётся для поисковиков и скринридеров. */}
          <h1 className="sr-only font-bold">Каталог</h1>

          {/* Промо-баннер */}
          <div className="mb-16">
            <CatalogPromoBanner
              eyebrow="Доставка СДЭК"
              headline={`Бесплатно по России от ${formatRub(SHIPPING_RULES.cdek_pvz.freeFromRub)}, в страны ЕАЭС от ${formatRub(CIS_DELIVERY_RULES.KZ.freeFromRub)}`}
              sub={`${preorder ? `Предзаказы отправим ${formatDayMonth(preorder.shipOn)}` : 'Собираем и отправляем в день заказа'}. В Беларусь бесплатно уже от ${formatRub(CIS_DELIVERY_RULES.BY.freeFromRub)}.`}
              link={{
                label: 'Как заказать в Беларусь, Казахстан, Армению и Киргизию',
                href: `${orderProcessPath(locale)}#${EAEU_GUIDE_ID}`,
              }}
            />
          </div>

          {groups.length === 0 ? (
            <p className="text-center opacity-60 py-32 font-lj-mono uppercase tracking-[0.06em]">
              Каталог скоро появится
            </p>
          ) : (
            <div className="flex flex-col gap-24">
              {groups.map((group, groupIndex) => {
                const density = densityForSlug(group.category.slug)
                return (
                  <CatalogGroupSection
                    key={group.category.id}
                    headingId={`cat-${group.category.id}`}
                    title={group.category.name}
                    href={categoryPath(group.category.slug)}
                    layout={density}
                    list={
                      hasViewToggle(group.category.slug)
                        ? group.products.map((p) => (
                            <CompactProductRow key={p.id} product={p} images={p.images} />
                          ))
                        : undefined
                    }
                  >
                    {group.products.map((p, i) => (
                      <ProductCard
                        key={p.id}
                        product={p}
                        stats={{ reagents: 0, instruments: 0, reactions: 0 }}
                        statMaxes={{ reagents: 1, instruments: 1, reactions: 1 }}
                        images={p.images}
                        density={density}
                        splitInstallments={splitOn}
                        // Только первая группа начинается в первом экране —
                        // остальные ниже, им хватает ленивой загрузки.
                        imageLoading={
                          groupIndex === 0 ? firstScreenCardLoading(density, i) : 'lazy'
                        }
                      />
                    ))}
                  </CatalogGroupSection>
                )
              })}
            </div>
          )}

          <p className="mt-16 font-lj-mono text-[length:var(--text-lj-mono-xs)] uppercase tracking-[0.08em] opacity-55">
            Всего в каталоге: {totalProducts}
          </p>
        </div>
      </LabSection>

      <PreFooterCta
        title="Не нашли что искали?"
        lead="Напишите нам — поможем подобрать набор под вашу задачу."
        cta={{ label: 'Связаться с нами', href: '/kontakty' }}
      />
    </>
  )
}
