import { In, type EntityManager } from 'typeorm'
import { MINI_KIT_COMPOSITIONS, REAGENT_COMBO_SLUGS } from '@ximi4ka-shop/shared/types/miniKits'
import {
  ROULETTE_DIGITAL_PRIZE_SLUGS,
  ROULETTE_EPIC_SLUGS,
  ROULETTE_GREY_MAX_PRICE_RUB,
  ROULETTE_LEGENDARY_SLUGS,
  ROULETTE_NEVER_PRIZE_SLUGS,
  ROULETTE_RARE_SLUGS,
} from '@ximi4ka-shop/shared/types/roulette'
import { Product } from '../../entities/Product.js'
import { ProductImage } from '../../entities/ProductImage.js'
import { ALL_REAGENTS_ONE_SKU, ALL_REAGENTS_SKU } from '../notifications/format.js'
import type { RoulettePoolProduct, RoulettePools } from './pick.js'

const COLLAGE_MAX = 4
const REAGENTS_CATEGORY_SLUG = 'reagents'

/**
 * Пулы призов из каталога. В призы попадают только опубликованные, в наличии,
 * не удалённые и не допы. Серый/зелёный — одиночные реактивы категории `reagents`
 * (без комбо, комплектов и сборок RRR/RRR1), остальные редкости — фиксированные слаги.
 * Нефизические призы (ROULETTE_DIGITAL_PRIZE_SLUGS) не опубликованы — их пускаем без
 * публикации, остальные условия те же.
 */
export async function loadRoulettePools(em: EntityManager): Promise<RoulettePools> {
  const repo = em.getRepository(Product)
  const reagentExclusions = [
    ...new Set([
      ...REAGENT_COMBO_SLUGS,
      ...ROULETTE_RARE_SLUGS,
      ...ROULETTE_EPIC_SLUGS,
      ...ROULETTE_LEGENDARY_SLUGS,
      ...ROULETTE_NEVER_PRIZE_SLUGS,
    ]),
  ]

  const reagents = await repo
    .createQueryBuilder('p')
    .innerJoin('p.categories', 'c', 'c.slug = :cat', { cat: REAGENTS_CATEGORY_SLUG })
    .where('p.isPublished = true')
    .andWhere("p.stockStatus = 'in_stock'")
    .andWhere('p.isAddon = false')
    .andWhere('p.slug NOT IN (:...excluded)', { excluded: reagentExclusions })
    .andWhere('(p.sku IS NULL OR p.sku NOT IN (:...bundles))', {
      bundles: [ALL_REAGENTS_SKU, ALL_REAGENTS_ONE_SKU],
    })
    .orderBy('p.slug', 'ASC')
    .getMany()

  const fixedSlugs = [...ROULETTE_RARE_SLUGS, ...ROULETTE_EPIC_SLUGS, ...ROULETTE_LEGENDARY_SLUGS]
  const fixed = await repo.find({
    where: [
      { slug: In(fixedSlugs), isPublished: true, stockStatus: 'in_stock', isAddon: false },
      {
        slug: In(fixedSlugs.filter((s) => ROULETTE_DIGITAL_PRIZE_SLUGS.includes(s))),
        stockStatus: 'in_stock',
        isAddon: false,
      },
    ],
    order: { slug: 'ASC' },
  })
  const fixedBySlug = new Map(fixed.map((p) => [p.slug, p]))
  const pickFixed = (list: readonly string[]): Product[] =>
    list.flatMap((s) => {
      const p = fixedBySlug.get(s)
      return p ? [p] : []
    })

  const rare = pickFixed(ROULETTE_RARE_SLUGS)
  const epic = pickFixed(ROULETTE_EPIC_SLUGS)
  const legendary = pickFixed(ROULETTE_LEGENDARY_SLUGS)

  // Состав комплектов без собственного фото — для коллажа (картинки найдём по слагам).
  const componentSlugs = [
    ...new Set(
      [...rare, ...epic, ...legendary].flatMap((p) => MINI_KIT_COMPOSITIONS[p.slug] ?? []),
    ),
  ]
  const components = componentSlugs.length
    ? await repo.find({ where: { slug: In(componentSlugs) }, select: { id: true, slug: true } })
    : []
  const componentIdBySlug = new Map(components.map((c) => [c.slug, c.id]))

  const imageProductIds = [
    ...new Set([...reagents, ...rare, ...epic, ...legendary].map((p) => p.id)),
    ...components.map((c) => c.id),
  ]
  const images = imageProductIds.length
    ? await em.getRepository(ProductImage).find({
        where: { productId: In(imageProductIds) },
        order: { sortOrder: 'ASC', id: 'ASC' },
      })
    : []
  const firstImage = new Map<string, string>()
  for (const img of images)
    if (!firstImage.has(img.productId)) firstImage.set(img.productId, img.url)

  const toPool = (p: Product): RoulettePoolProduct => {
    const imageUrl = firstImage.get(p.id) ?? null
    const item: RoulettePoolProduct = {
      id: p.id,
      slug: p.slug,
      name: p.name,
      sku: p.sku,
      priceRub: p.priceRub,
      imageUrl,
    }
    if (!imageUrl) {
      const collage = (MINI_KIT_COMPOSITIONS[p.slug] ?? [])
        .map((s) => componentIdBySlug.get(s))
        .flatMap((id) => {
          const url = id ? firstImage.get(id) : undefined
          return url ? [url] : []
        })
        .slice(0, COLLAGE_MAX)
      if (collage.length > 0) item.collage = collage
    }
    return item
  }

  return {
    common: reagents.filter((p) => p.priceRub <= ROULETTE_GREY_MAX_PRICE_RUB).map(toPool),
    uncommon: reagents.filter((p) => p.priceRub > ROULETTE_GREY_MAX_PRICE_RUB).map(toPool),
    rare: rare.map(toPool),
    epic: epic.map(toPool),
    legendary: legendary.map(toPool),
  }
}
