import { describe, it, expect, vi, afterEach } from 'vitest'

// Mock @/lib/api so the page module can be imported without a live API and
// so the drift test below has a deterministic "DB" to query. The `known` set
// mirrors the slugs we expect to exist in the production DB; if a flagship
// is added to SITE_CATALOG with a slug outside this set, the drift test
// fails — forcing the contributor to either fix the slug or update both
// this mirror AND the DB seed.
vi.mock('@/lib/api', async () => {
  const actual = await vi.importActual<typeof import('@/lib/api')>('@/lib/api')
  return {
    ...actual,
    getPublishedProduct: vi.fn().mockImplementation((slug: string) => {
      const known = new Set([
        'himichka-30',
        'mini-himichka',
        'elektrohimichka',
        'bolshoi-nabor-dlya-oge',
      ])
      if (known.has(slug)) {
        return Promise.resolve({
          id: 'mock',
          slug,
          sku: 'X',
          name: 'X',
          shortDescription: null,
          longDescriptionBlocks: [],
          priceRub: 0,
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
        })
      }
      return Promise.reject(new Error(`Slug "${slug}" not found in mock DB`))
    }),
  }
})

vi.mock('@/components/marketing', async () => {
  const actual =
    await vi.importActual<typeof import('@/components/marketing')>('@/components/marketing')
  return { ...actual, Hero: () => null, Manifesto: () => null, PreFooterCta: () => null }
})
vi.mock('@/components/ProductCard', () => ({ ProductCard: () => null }))
vi.mock('@/components/wholesale/WholesaleHomeSection', () => ({
  WholesaleHomeSection: () => <section id="wholesale" />,
}))
vi.mock('@/components/ui', async () => {
  const actual = await vi.importActual<typeof import('@/components/ui')>('@/components/ui')
  return { ...actual, Ticker: () => null }
})

import HomePage, { generateMetadata, revalidate } from './page'
import * as api from '@/lib/api'

describe('HomePage', () => {
  it('is an async Server Component', () => {
    // HomePage fetches data, so it must be declared `async`.
    expect(HomePage.constructor.name).toBe('AsyncFunction')
  })

  it('enables ISR with a 60-second revalidate window', () => {
    expect(revalidate).toBe(60)
  })
})

describe('HomePage generateMetadata', () => {
  const params = Promise.resolve({ locale: 'ru' })
  const homePage = (overrides: Record<string, unknown> = {}) =>
    ({
      id: 'h',
      slug: 'home',
      title: 'Главная',
      blocks: [],
      isPublished: true,
      translations: {},
      ...overrides,
    }) as unknown as Awaited<ReturnType<typeof api.getPage>>

  // restoreAllMocks сбросил бы и vi.fn из vi.mock выше — восстанавливаем только свой spy.
  let getPageSpy: { mockRestore: () => void } | undefined
  afterEach(() => {
    getPageSpy?.mockRestore()
  })

  it('без metaTitle и с title «Главная» берёт дефолт с брендом', async () => {
    getPageSpy = vi.spyOn(api, 'getPage').mockResolvedValue(homePage())
    const meta = await generateMetadata({ params })
    expect(meta.title).toBe('Химичка — наборы для химических опытов и лабораторные реактивы')
  })

  it('берёт дефолт, когда страница home недоступна', async () => {
    getPageSpy = vi.spyOn(api, 'getPage').mockRejectedValue(new Error('down'))
    const meta = await generateMetadata({ params })
    expect(meta.title).toBe('Химичка — наборы для химических опытов и лабораторные реактивы')
  })

  it('описание по умолчанию — самостоятельная работа с 14 лет, без «для детей»', async () => {
    getPageSpy = vi.spyOn(api, 'getPage').mockResolvedValue(homePage())
    const meta = await generateMetadata({ params })
    expect(meta.description).toBe(
      'Наборы для химических опытов и реактивы для самостоятельной работы с 14 лет: методичка к каждому опыту, подготовка к ОГЭ и ЕГЭ, доставка СДЭК по России.',
    )
  })

  it('metaTitle из CMS важнее дефолта', async () => {
    getPageSpy = vi
      .spyOn(api, 'getPage')
      .mockResolvedValue(homePage({ metaTitle: 'Свой заголовок' }))
    const meta = await generateMetadata({ params })
    expect(meta.title).toBe('Свой заголовок')
  })
})

describe('SITE_CATALOG', () => {
  it('содержит «Химичку ОГЭ» четвёртой карточкой после трёх флагманов', async () => {
    const { SITE_CATALOG } = await import('./page')
    expect(SITE_CATALOG.map((e) => e.slug)).toEqual([
      'himichka-30',
      'mini-himichka',
      'elektrohimichka',
      'bolshoi-nabor-dlya-oge',
    ])
  })

  it('шкалы статов покрывают максимум по каждому показателю каталога', async () => {
    const { SITE_CATALOG, SITE_CATALOG_STAT_MAXES } = await import('./page')
    for (const key of ['reagents', 'instruments', 'reactions'] as const) {
      expect(SITE_CATALOG_STAT_MAXES[key]).toBe(Math.max(...SITE_CATALOG.map((e) => e.stats[key])))
    }
  })
})

describe('SITE_CATALOG: возраст', () => {
  it('у трёх флагманов на плашке возраст 14+', async () => {
    const { SITE_CATALOG } = await import('./page')
    for (const sku of ['X-30', 'X-MINI', 'X-EL']) {
      const card = SITE_CATALOG.find((c) => c.sku === sku)
      expect(card?.chips, sku).toContain('14+')
    }
  })
})

describe('SITE_CATALOG drift', () => {
  it('every flagship slug resolves to a published mock product', async () => {
    const { SITE_CATALOG } = await import('./page')
    const { getPublishedProduct } = await import('@/lib/api')
    for (const entry of SITE_CATALOG) {
      const product = await getPublishedProduct(entry.slug).catch(() => null)
      expect(
        product,
        `Slug "${entry.slug}" did not resolve in the mock DB — either fix the slug in SITE_CATALOG or update the \`known\` set in this test file (and seed the DB).`,
      ).not.toBeNull()
    }
  })
})

describe('HomePage: блок «Заказ и доставка»', () => {
  it('показывает блок между «Как это работает» и «Оптом» со ссылкой на /order-process', async () => {
    const { render, screen } = await import('@testing-library/react')
    vi.spyOn(api, 'getPage').mockRejectedValue(new Error('down'))
    vi.spyOn(api, 'listPublishedProducts').mockRejectedValue(new Error('down'))
    vi.spyOn(api, 'getPublicSettings').mockRejectedValue(new Error('down'))
    vi.spyOn(api, 'listCategories').mockRejectedValue(new Error('down'))

    render(await HomePage({ params: Promise.resolve({ locale: 'ru' }) }))

    expect(screen.getByRole('heading', { level: 2, name: 'Заказ и доставка' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Подробнее о заказе и доставке' })).toHaveAttribute(
      'href',
      '/order-process',
    )
    const how = document.getElementById('how-it-works')
    const order = document.getElementById('order-process')
    const wholesale = document.getElementById('wholesale')
    expect(how && order && wholesale).toBeTruthy()
    // how-it-works → order-process → wholesale
    expect(how!.compareDocumentPosition(order!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(
      order!.compareDocumentPosition(wholesale!) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()
  })
})

describe('HomePage: блок «Готовые наборы»', () => {
  it('карточки наборов стоят ровно по верхнему краю, без лесенки, и тянутся на высоту ряда', async () => {
    const { render, screen } = await import('@testing-library/react')
    vi.spyOn(api, 'getPage').mockRejectedValue(new Error('down'))
    vi.spyOn(api, 'listPublishedProducts').mockRejectedValue(new Error('down'))
    vi.spyOn(api, 'getPublicSettings').mockRejectedValue(new Error('down'))
    vi.spyOn(api, 'listCategories').mockRejectedValue(new Error('down'))

    render(await HomePage({ params: Promise.resolve({ locale: 'ru' }) }))

    const heading = screen.getByRole('heading', { level: 2, name: 'Готовые наборы' })
    const section = heading.closest('section')!
    // ProductCard здесь заглушка — проверяем ячейки сетки, в которых стоят карточки.
    const cells = section.querySelectorAll('.grid > div')
    expect(cells).toHaveLength(4)
    cells.forEach((cell) => {
      expect(cell.className).not.toMatch(/translate-y/)
      expect(cell).toHaveClass('h-full')
    })
  })
})

describe('HomePage: отзывы', () => {
  // restoreAllMocks сбросил бы и vi.fn из vi.mock выше — восстанавливаем только свои spy.
  let spies: { mockRestore: () => void }[] = []
  afterEach(() => {
    spies.forEach((s) => s.mockRestore())
    spies = []
  })

  const renderHome = async (testimonials: unknown[]) => {
    const { render } = await import('@testing-library/react')
    spies = [
      vi.spyOn(api, 'getPage').mockRejectedValue(new Error('down')),
      vi.spyOn(api, 'listPublishedProducts').mockRejectedValue(new Error('down')),
      vi.spyOn(api, 'listCategories').mockRejectedValue(new Error('down')),
      vi
        .spyOn(api, 'getPublicSettings')
        .mockResolvedValue({ testimonials } as unknown as Awaited<
          ReturnType<typeof api.getPublicSettings>
        >),
    ]
    render(await HomePage({ params: Promise.resolve({ locale: 'ru' }) }))
  }

  it('без отзывов в настройках блок не показывается (заглушек нет)', async () => {
    const { screen } = await import('@testing-library/react')
    await renderHome([])
    expect(screen.queryByRole('heading', { name: /Отзывы покупателей/ })).toBeNull()
    expect(document.body.textContent).not.toMatch(/родител/i)
  })

  it('настоящие отзывы из настроек показываются под заголовком «Отзывы покупателей»', async () => {
    const { screen } = await import('@testing-library/react')
    await renderHome([
      { quote: 'Опыты получились с первого раза.', author: 'Ирина', location: 'Томск' },
    ])
    expect(screen.getByRole('heading', { name: /Отзывы покупателей/ })).toBeInTheDocument()
    expect(screen.getByText('Опыты получились с первого раза.')).toBeInTheDocument()
  })
})

describe('HomePage: блок «Комбо»', () => {
  let spies: { mockRestore: () => void }[] = []
  afterEach(() => {
    spies.forEach((s) => s.mockRestore())
    spies = []
  })

  const combo = (slug: string) =>
    ({ id: `id-${slug}`, slug, name: slug, images: [] }) as unknown as Awaited<
      ReturnType<typeof api.listProductsByCategory>
    >['data'][number]

  const renderHome = async (combos: () => Promise<unknown>) => {
    const { render } = await import('@testing-library/react')
    spies = [
      vi.spyOn(api, 'getPage').mockRejectedValue(new Error('down')),
      vi.spyOn(api, 'listPublishedProducts').mockRejectedValue(new Error('down')),
      vi.spyOn(api, 'getPublicSettings').mockRejectedValue(new Error('down')),
      vi.spyOn(api, 'listCategories').mockRejectedValue(new Error('down')),
      vi
        .spyOn(api, 'listProductsByCategory')
        .mockImplementation(() => combos() as ReturnType<typeof api.listProductsByCategory>),
    ]
    render(await HomePage({ params: Promise.resolve({ locale: 'ru' }) }))
  }

  it('идёт сразу после «Готовых наборов» и ведёт в категорию комбо', async () => {
    const { screen } = await import('@testing-library/react')
    await renderHome(() =>
      Promise.resolve({ data: [combo('vse-tri-nabora'), combo('all-4-kits')], meta: {} }),
    )

    expect(api.listProductsByCategory).toHaveBeenCalledWith('combo', expect.anything())
    const heading = screen.getByRole('heading', { level: 2, name: 'Комбо' })
    const kits = screen.getByRole('heading', { level: 2, name: /Готовые наборы/ })
    const section = document.getElementById('combo')
    expect(section).toContainElement(heading)
    expect(kits.compareDocumentPosition(heading) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    // между наборами и комбо других секций нет
    expect(kits.closest('section')!.nextElementSibling).toBe(section)
    expect(screen.getByRole('link', { name: 'Все комбо →' })).toHaveAttribute(
      'href',
      '/categories/combo',
    )
  })

  it('без комбо (пустая категория или api недоступен) блока нет', async () => {
    const { screen } = await import('@testing-library/react')
    await renderHome(() => Promise.resolve({ data: [], meta: {} }))
    expect(screen.queryByRole('heading', { name: 'Комбо' })).toBeNull()

    const { cleanup } = await import('@testing-library/react')
    cleanup()
    spies.forEach((s) => s.mockRestore())
    await renderHome(() => Promise.reject(new Error('down')))
    expect(screen.queryByRole('heading', { name: 'Комбо' })).toBeNull()
  })
})
