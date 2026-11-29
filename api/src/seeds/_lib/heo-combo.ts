// Комбо «Химичка 3.0 + Электро + ОГЭ» (решение владельца от 29.11.2026): три набора
// одним заказом за 7777 ₽, категория «Комбо». Факты о наборах — только из их карточек:
// himichka-30-card.ts, electro-card.ts, oge-card.ts.
//
// Создаёт товар, если его нет; существующий не трогает (правки делаются в админке).
// Фото — главные фото трёх наборов, коробки — из SHIPPING_OVERRIDES, вес — сумма
// весов наборов, зачёркнутая цена — сумма их текущих цен. Одна транзакция.
import type { DataSource, EntityManager } from 'typeorm'
import { In, IsNull } from 'typeorm'
import type { Block, StockStatus } from '@ximi4ka-shop/shared'
import { Product } from '../../entities/Product.js'
import { ProductCategory } from '../../entities/ProductCategory.js'
import { ProductImage } from '../../entities/ProductImage.js'
import { characteristicsBlock, escapeHtml, h2, p } from './card-html.js'
import { ELECTRO_REAGENTS_COUNT } from './electro-card.js'
import { HIMICHKA_30_REAGENTS_COUNT } from './himichka-30-card.js'
import { OGE_REAGENTS_COUNT } from './oge-card.js'
import { SHIPPING_OVERRIDES } from './tilda-shipping.js'

// Числа реактивов — из составов наборов, чтобы текст не разошёлся с карточками.
const H = HIMICHKA_30_REAGENTS_COUNT
const E = ELECTRO_REAGENTS_COUNT
const O = OGE_REAGENTS_COUNT

export const HEO_SLUG = 'himichka-elektro-oge'
export const HEO_SKU = '7VGOGE26'
export const HEO_NAME = 'Химичка 3.0 + Электро + ОГЭ'
export const HEO_PRICE_RUB = 7777
export const HEO_COMPONENTS = ['himichka-30', 'elektrohimichka', 'bolshoi-nabor-dlya-oge'] as const
// Рядом с другими комбо наборов («Химичка и Электрохимичка» — 30, «Все три набора!» — 31).
const HEO_SORT_ORDER = 30
const COMBO_CATEGORY_SLUG = 'combo'

export const HEO_META_TITLE = 'Химичка 3.0, Электрохимичка и набор для ОГЭ по химии'

export const HEO_META_DESCRIPTION =
  'Три набора для опытов по химии одним заказом: Химичка 3.0 «161 в 1», Электрохимичка ' +
  'для электролиза и ОВР и набор для практической части ОГЭ.'

export const HEO_SHORT_DESCRIPTION =
  'Три набора для опытов по химии одним заказом: Химичка 3.0 «161 в 1», Электрохимичка для ' +
  'электролиза и ОВР и Химичка ОГЭ для подготовки к экспериментальной части экзамена.'

const KIT_LINES: ReadonlyArray<[name: string, what: string]> = [
  [
    'Химичка 3.0 «161 в 1»',
    `${H} реактивов и фенолфталеин, 6 пробирок, штатив, портативный разогреватель, таблица ` +
      'Менделеева и растворимости, методичка',
  ],
  [
    'Электрохимичка',
    `${E} реактивов, блок питания, графитовые стержни, провода с крокодилами, светодиод, ` +
      'чашки Петри, защитные очки, Электрометодичка',
  ],
  [
    'Химичка ОГЭ',
    `${O} реактивов и 2 индикатора, 5 пробирок, штатив, методичка на 110+ реакций, месяц ` +
      'доступа к модулю ОГЭ на учебной платформе',
  ],
]

/** Блок «Состав» в формате вкладки витрины: три набора, у каждого — главное из коробки. */
export function heoContentsBlock(): Block {
  const items = KIT_LINES.map(
    ([name, what]) => `<li><strong>${escapeHtml(name)}</strong> — ${escapeHtml(what)}</li>`,
  ).join('')
  return {
    type: 'paragraph',
    html:
      `<h3>Состав</h3><ul>${items}</ul>` +
      '<p>Полный перечень реактивов с концентрациями и объёмами — на страницах наборов.</p>',
  }
}

export function buildHeoLongDescription(): Block[] {
  return [
    h2('Три набора Химички в одном заказе'),
    p(
      'Комплект для тех, кто хочет заниматься химией всерьёз: на опытах разобраться в реакциях, ' +
        'увидеть электролиз своими глазами и подготовиться к экспериментальной части ОГЭ по ' +
        'химии. В заказе три набора для опытов — Химичка 3.0, Электрохимичка и Химичка ОГЭ. ' +
        'Каждый приезжает в своей коробке, со своими реактивами, оборудованием и методичкой. ' +
        'Комплектом они стоят дешевле, чем по отдельности.',
    ),
    h2('Химичка 3.0 «161 в 1»: основа практической химии'),
    p(
      `Больше всего опытов — «161 в 1». В наборе ${H} реактивов и индикатор фенолфталеин: ` +
        'кислота, щёлочь, растворы и сухие реактивы. В коробке шесть пробирок, штатив, зажим, ' +
        'портативный разогреватель, пипетки Пастера, таблица Менделеева и таблица ' +
        'растворимости. Методичка объясняет, какие реактивы смешивать и что должно получиться.',
    ),
    h2('Электрохимичка: электролиз и окислительно-восстановительные реакции'),
    p(
      `Набор для следующего шага: ${E} реактивов, блок питания, графитовые стержни, провода с ` +
        'крокодилами и светодиод. С ним можно провести электролиз растворов и разобрать ' +
        'окислительно-восстановительные реакции на практике. В комплекте чашки Петри, ' +
        'мерный стаканчик, защитные очки и Электрометодичка с описанием опытов.',
    ),
    h2('Химичка ОГЭ: подготовка к экспериментальной части экзамена'),
    p(
      'В практической части ОГЭ по химии (задание 23) нужно провести реакции с выданными ' +
        'веществами, определить их по признакам и записать уравнения. Набор собран под эту ' +
        `задачу: ${O} реактивов, 2 индикатора, пробирки и штатив, методичка на 110+ реакций и ` +
        'месяц доступа к модулю ОГЭ на учебной платформе Химички. Он дополняет учебник и ' +
        'занятия с учителем, но не заменяет их.',
    ),
    h2('Кому подойдёт комплект'),
    p(
      'Подросткам с 14 лет и взрослым, которые готовятся к ОГЭ по химии и хотят выйти за ' +
        'рамки экзаменационных опытов, химическим кружкам и всем, кто выбирает подарок ' +
        'человеку, который увлекается наукой. Наборы не повторяют друг друга: ' +
        'Химичка 3.0 даёт базу, Электрохимичка — электролиз и ОВР, Химичка ОГЭ — отработку ' +
        'экзаменационного задания.',
    ),
    h2('Меры предосторожности'),
    p(
      'Работайте по методичкам, в защитных очках и перчатках, на ровной поверхности, в ' +
        'проветриваемом помещении и с малыми количествами веществ. В наборах есть кислоты, ' +
        'щёлочь и раствор аммиака: не пробуйте реактивы на вкус и не смешивайте их ' +
        'произвольно, после опытов вымойте руки и посуду. При попадании на кожу или в глаза ' +
        'промойте большим количеством воды и обратитесь к врачу. Храните реактивы в месте, ' +
        'недоступном для детей. Защитные очки входят только в Электрохимичку.',
    ),
    p('Для самостоятельного применения с 14 лет. Младше 14 лет — только вместе со взрослыми.'),
    heoContentsBlock(),
    characteristicsBlock([
      ['Наборов в комплекте', '3: Химичка 3.0, Электрохимичка, Химичка ОГЭ'],
      ['Реактивов', `${H} + ${E} + ${O}`],
      ['Методички', '3 бумажные, по одной в каждом наборе'],
      ['Доступ к платформе', '1 месяц, модуль ОГЭ'],
      ['Доставка', '3 коробки, по одной на набор'],
    ]),
    h2('Частые вопросы о комплекте'),
    {
      type: 'faq',
      items: [
        {
          question: 'Чем этот комплект отличается от «Всех трёх наборов»?',
          answer:
            'Вместо Мини-Химички в нём набор для подготовки к ОГЭ по химии. Получается база ' +
            '(Химичка 3.0), электролиз и ОВР (Электрохимичка) и отработка задания 23 ' +
            'экзамена (Химичка ОГЭ).',
        },
        {
          question: 'Подходит ли комплект для подготовки к ОГЭ по химии?',
          answer:
            'Да, для экспериментальной части: Химичка ОГЭ собрана под задание 23, а Химичка ' +
            '3.0 и Электрохимичка расширяют практику реакциями, которых нет в экзаменационном ' +
            'перечне. Комплект дополняет подготовку по учебнику, но не заменяет её.',
        },
        {
          question: 'Наборы приходят в одной коробке?',
          answer:
            'Нет, каждый набор едет в своей коробке, со своими реактивами, оборудованием и ' +
            'методичкой. Стоимость доставки рассчитывается при оформлении заказа.',
        },
        {
          question: 'С какого возраста можно заниматься самостоятельно?',
          answer:
            'Для самостоятельного применения с 14 лет. Младше 14 лет — только вместе со ' +
            'взрослыми. Опыты проводите по методичкам, в защитных очках и перчатках.',
        },
      ],
    },
  ]
}

export interface HeoComboReport {
  slug: string
  dryRun: boolean
  action: 'created' | 'exists'
  productId: string | null
  priceRub: number
  compareAtPriceRub: number | null
  isPublished: boolean
  // Что уйдёт в СДЭК и на витрину — проверить в dry-run до записи.
  stockStatus: StockStatus
  weightG: number | null
  shipBoxes: string[]
  images: number | null
}

// Статус комбо — худший из статусов входящего: нет хоть одного набора — нет и комбо.
function comboStockStatus(statuses: StockStatus[]): StockStatus {
  if (statuses.includes('out_of_stock')) return 'out_of_stock'
  if (statuses.includes('preorder')) return 'preorder'
  return 'in_stock'
}

async function components(em: EntityManager): Promise<Product[]> {
  const rows = await em.find(Product, {
    where: { slug: In([...HEO_COMPONENTS]), deletedAt: IsNull() },
    relations: { images: true },
  })
  const bySlug = new Map(rows.map((r) => [r.slug, r]))
  return HEO_COMPONENTS.map((slug) => {
    const kit = bySlug.get(slug)
    if (!kit) throw new Error(`Товар ${slug} не найден в БД`)
    return kit
  })
}

export async function applyHeoCombo(
  dataSource: DataSource,
  options: { dryRun?: boolean; publish?: boolean } = {},
): Promise<HeoComboReport> {
  const dryRun = options.dryRun === true
  const publish = options.publish === true
  return dataSource.transaction(async (em) => {
    const combo = await em.findOne(ProductCategory, { where: { slug: COMBO_CATEGORY_SLUG } })
    if (!combo) throw new Error(`Категория ${COMBO_CATEGORY_SLUG} не найдена в БД`)
    const kits = await components(em)
    const sumRub = kits.reduce((n, k) => n + k.priceRub, 0)
    const compareAtPriceRub = sumRub > HEO_PRICE_RUB ? sumRub : null

    const existing = await em.findOne(Product, { where: { slug: HEO_SLUG }, withDeleted: true })
    if (existing?.deletedAt) {
      throw new Error(
        `Товар ${HEO_SLUG} удалён (deleted_at); восстановите его в админке — скрипт его не воскрешает`,
      )
    }
    if (existing) {
      return {
        slug: HEO_SLUG,
        dryRun,
        action: 'exists',
        productId: existing.id,
        priceRub: existing.priceRub,
        compareAtPriceRub: existing.compareAtPriceRub,
        isPublished: existing.isPublished,
        stockStatus: existing.stockStatus,
        weightG: existing.weightG,
        shipBoxes: existing.shipBoxes,
        images: null,
      }
    }

    const images = kits.flatMap((k) => {
      const first = [...(k.images ?? [])].sort((a, b) => a.sortOrder - b.sortOrder)[0]
      return first ? [{ url: first.url, alt: `${HEO_NAME}: ${k.name}` }] : []
    })
    const weights = kits.map((k) => k.weightG)
    const rule = SHIPPING_OVERRIDES[HEO_SLUG] ?? {}
    // Без веса хоть одного набора — вес из таблицы коробок: иначе СДЭК посчитал бы 100 г.
    const weightG = weights.every((w) => w !== null && w > 0)
      ? weights.reduce<number>((n, w) => n + (w ?? 0), 0)
      : (rule.weightG ?? null)
    const stockStatus = comboStockStatus(kits.map((k) => k.stockStatus))
    const shipBoxes = rule.shipBoxes ?? []

    const report: HeoComboReport = {
      slug: HEO_SLUG,
      dryRun,
      action: 'created',
      productId: null,
      priceRub: HEO_PRICE_RUB,
      compareAtPriceRub,
      isPublished: publish,
      stockStatus,
      weightG,
      shipBoxes,
      images: images.length,
    }
    if (dryRun) return report

    const created = await em.save(
      em.create(Product, {
        slug: HEO_SLUG,
        sku: HEO_SKU,
        name: HEO_NAME,
        shortDescription: HEO_SHORT_DESCRIPTION,
        longDescriptionBlocks: buildHeoLongDescription(),
        metaTitle: HEO_META_TITLE,
        metaDescription: HEO_META_DESCRIPTION,
        priceRub: HEO_PRICE_RUB,
        compareAtPriceRub,
        stockStatus,
        isPublished: publish,
        sortOrder: HEO_SORT_ORDER,
        ogImage: images[0]?.url ?? null,
        weightG,
        shipBoxes,
        looseUnits: rule.looseUnits ?? 1,
        minBox: rule.minBox ?? null,
      }),
    )
    // Связь «категория — товары» хранит сторона категории (@JoinTable там).
    await em.createQueryBuilder().relation(ProductCategory, 'products').of(combo).add(created.id)
    if (images.length > 0) {
      await em.insert(
        ProductImage,
        images.map((img, i) => ({
          productId: created.id,
          url: img.url,
          alt: img.alt,
          sortOrder: i,
        })),
      )
    }
    report.productId = created.id
    return report
  })
}
