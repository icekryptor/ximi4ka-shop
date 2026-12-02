import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import {
  ApiError,
  listPublishedProducts,
  getPublishedProduct,
  listCategories,
  getCategory,
  listProductsByCategory,
  getPage,
  listPages,
  listBlogPosts,
  getBlogPostBySlug,
  getPublicSettings,
  submitCheckout,
  getOrderStatus,
  searchCatalog,
  suggestCdekCities,
  getCdekPoints,
  getRouletteMe,
  spinRoulette,
} from './api'

function jsonResponse(status: number, body: unknown, ok = status >= 200 && status < 300) {
  return {
    ok,
    status,
    json: async () => body,
  } as unknown as Response
}

function nonJsonResponse(status: number, text = 'Internal Server Error') {
  return {
    ok: false,
    status,
    json: async () => {
      throw new Error('not json')
    },
    text: async () => text,
  } as unknown as Response
}

describe('api client', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  describe('listPublishedProducts', () => {
    it('calls /api/public/products without query string when no args', async () => {
      const mockResponse = {
        data: [],
        pagination: { limit: 20, offset: 0, total: 0 },
      }
      const fetchMock = vi.fn().mockResolvedValue(jsonResponse(200, mockResponse))
      vi.stubGlobal('fetch', fetchMock)

      const result = await listPublishedProducts()

      expect(result).toEqual(mockResponse)
      expect(fetchMock).toHaveBeenCalledTimes(1)
      const [url, init] = fetchMock.mock.calls[0]
      expect(url).toBe('http://localhost:3001/api/public/products')
      expect(init.headers).toEqual(expect.objectContaining({ 'content-type': 'application/json' }))
    })

    it('serializes limit and offset as a query string', async () => {
      const mockResponse = {
        data: [],
        pagination: { limit: 10, offset: 5, total: 0 },
      }
      const fetchMock = vi.fn().mockResolvedValue(jsonResponse(200, mockResponse))
      vi.stubGlobal('fetch', fetchMock)

      await listPublishedProducts({ limit: 10, offset: 5 })

      const [url] = fetchMock.mock.calls[0]
      expect(url).toBe('http://localhost:3001/api/public/products?limit=10&offset=5')
    })

    it('allows passing only limit', async () => {
      const fetchMock = vi
        .fn()
        .mockResolvedValue(
          jsonResponse(200, { data: [], pagination: { limit: 3, offset: 0, total: 0 } }),
        )
      vi.stubGlobal('fetch', fetchMock)

      await listPublishedProducts({ limit: 3 })

      const [url] = fetchMock.mock.calls[0]
      expect(url).toBe('http://localhost:3001/api/public/products?limit=3')
    })
  })

  describe('getPublishedProduct', () => {
    it('calls /api/public/products/:slug and unwraps data', async () => {
      const product = {
        id: 'p1',
        slug: 'kit',
        sku: null,
        name: 'Kit',
        shortDescription: null,
        longDescriptionBlocks: [],
        priceRub: 100,
        compareAtPriceRub: null,
        stockStatus: 'in_stock',
        isPublished: true,
        sortOrder: 0,
        images: [],
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      }
      const fetchMock = vi.fn().mockResolvedValue(jsonResponse(200, { data: product }))
      vi.stubGlobal('fetch', fetchMock)

      const result = await getPublishedProduct('kit')

      expect(result).toEqual(product)
      const [url] = fetchMock.mock.calls[0]
      expect(url).toBe('http://localhost:3001/api/public/products/kit')
    })

    it('URL-encodes slugs with special characters', async () => {
      const fetchMock = vi.fn().mockResolvedValue(jsonResponse(200, { data: { id: 'p' } }))
      vi.stubGlobal('fetch', fetchMock)

      await getPublishedProduct('slug with spaces')

      const [url] = fetchMock.mock.calls[0]
      expect(url).toBe('http://localhost:3001/api/public/products/slug%20with%20spaces')
    })

    it('throws ApiError on 404 with envelope', async () => {
      vi.stubGlobal(
        'fetch',
        vi
          .fn()
          .mockResolvedValue(
            jsonResponse(
              404,
              { error: { code: 'product_not_found', message: 'Not found' } },
              false,
            ),
          ),
      )

      await expect(getPublishedProduct('nope')).rejects.toBeInstanceOf(ApiError)
      await expect(getPublishedProduct('nope')).rejects.toMatchObject({
        status: 404,
        code: 'product_not_found',
        message: 'Not found',
      })
    })

    it('throws ApiError with fallback message on non-JSON 500', async () => {
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue(nonJsonResponse(500)))

      const err: unknown = await getPublishedProduct('boom').catch((e: unknown) => e)
      expect(err).toBeInstanceOf(ApiError)
      const apiErr = err as ApiError
      expect(apiErr.status).toBe(500)
      expect(apiErr.code).toBe('unknown')
      expect(apiErr.message).toContain('500')
    })

    it('passes error details through when present', async () => {
      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue(
          jsonResponse(
            422,
            {
              error: {
                code: 'validation_error',
                message: 'Bad',
                details: { field: 'slug' },
              },
            },
            false,
          ),
        ),
      )

      const err: unknown = await getPublishedProduct('bad').catch((e: unknown) => e)
      expect(err).toBeInstanceOf(ApiError)
      expect((err as ApiError).details).toEqual({ field: 'slug' })
    })
  })

  describe('listCategories', () => {
    it('calls /api/public/categories and returns paginated envelope', async () => {
      const mockResponse = {
        data: [],
        pagination: { limit: 20, offset: 0, total: 0 },
      }
      const fetchMock = vi.fn().mockResolvedValue(jsonResponse(200, mockResponse))
      vi.stubGlobal('fetch', fetchMock)

      const result = await listCategories()

      expect(result).toEqual(mockResponse)
      const [url] = fetchMock.mock.calls[0]
      expect(url).toBe('http://localhost:3001/api/public/categories')
    })
  })

  describe('getCategory', () => {
    it('calls /api/public/categories/:slug and unwraps data', async () => {
      const category = {
        id: 'c1',
        slug: 'kits',
        name: 'Kits',
        parentId: null,
        metaTitle: null,
        metaDescription: null,
        sortOrder: 0,
        translations: {},
      }
      const fetchMock = vi.fn().mockResolvedValue(jsonResponse(200, { data: category }))
      vi.stubGlobal('fetch', fetchMock)

      const result = await getCategory('kits')

      expect(result).toEqual(category)
      const [url] = fetchMock.mock.calls[0]
      expect(url).toBe('http://localhost:3001/api/public/categories/kits')
    })
  })

  describe('listProductsByCategory', () => {
    it('calls /api/public/categories/:slug/products with no query when no opts', async () => {
      const mockResponse = {
        data: [],
        pagination: { limit: 20, offset: 0, total: 0 },
      }
      const fetchMock = vi.fn().mockResolvedValue(jsonResponse(200, mockResponse))
      vi.stubGlobal('fetch', fetchMock)

      const result = await listProductsByCategory('kits')

      expect(result).toEqual(mockResponse)
      const [url] = fetchMock.mock.calls[0]
      expect(url).toBe('http://localhost:3001/api/public/categories/kits/products')
    })

    it('serializes limit and offset as a query string', async () => {
      const fetchMock = vi
        .fn()
        .mockResolvedValue(
          jsonResponse(200, { data: [], pagination: { limit: 10, offset: 5, total: 0 } }),
        )
      vi.stubGlobal('fetch', fetchMock)

      await listProductsByCategory('kits', { limit: 10, offset: 5 })

      const [url] = fetchMock.mock.calls[0]
      expect(url).toBe(
        'http://localhost:3001/api/public/categories/kits/products?limit=10&offset=5',
      )
    })

    it('URL-encodes slugs with special characters', async () => {
      const fetchMock = vi
        .fn()
        .mockResolvedValue(
          jsonResponse(200, { data: [], pagination: { limit: 20, offset: 0, total: 0 } }),
        )
      vi.stubGlobal('fetch', fetchMock)

      await listProductsByCategory('slug with spaces')

      const [url] = fetchMock.mock.calls[0]
      expect(url).toBe('http://localhost:3001/api/public/categories/slug%20with%20spaces/products')
    })

    it('throws ApiError on 404', async () => {
      vi.stubGlobal(
        'fetch',
        vi
          .fn()
          .mockResolvedValue(
            jsonResponse(
              404,
              { error: { code: 'category_not_found', message: 'Not found' } },
              false,
            ),
          ),
      )

      await expect(listProductsByCategory('nope')).rejects.toMatchObject({
        status: 404,
        code: 'category_not_found',
      })
    })
  })

  describe('getPage', () => {
    it('calls /api/public/pages/:slug and unwraps data', async () => {
      const page = {
        id: 'pg1',
        slug: 'about',
        title: 'About',
        blocks: [],
        metaTitle: null,
        metaDescription: null,
        ogImage: null,
        canonicalUrl: null,
        noindex: false,
        translations: {},
        isPublished: true,
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      }
      const fetchMock = vi.fn().mockResolvedValue(jsonResponse(200, { data: page }))
      vi.stubGlobal('fetch', fetchMock)

      const result = await getPage('about')

      expect(result).toEqual(page)
      const [url] = fetchMock.mock.calls[0]
      expect(url).toBe('http://localhost:3001/api/public/pages/about')
    })

    it('URL-encodes page slug', async () => {
      const fetchMock = vi.fn().mockResolvedValue(jsonResponse(200, { data: {} }))
      vi.stubGlobal('fetch', fetchMock)

      await getPage('o nas')

      const [url] = fetchMock.mock.calls[0]
      expect(url).toBe('http://localhost:3001/api/public/pages/o%20nas')
    })
  })

  describe('listPages', () => {
    it('calls /api/public/pages without query string when no args', async () => {
      const mockResponse = {
        data: [],
        pagination: { limit: 50, offset: 0, total: 0 },
      }
      const fetchMock = vi.fn().mockResolvedValue(jsonResponse(200, mockResponse))
      vi.stubGlobal('fetch', fetchMock)

      const result = await listPages()

      expect(result).toEqual(mockResponse)
      const [url] = fetchMock.mock.calls[0]
      expect(url).toBe('http://localhost:3001/api/public/pages')
    })

    it('serializes limit and offset as a query string', async () => {
      const fetchMock = vi
        .fn()
        .mockResolvedValue(
          jsonResponse(200, { data: [], pagination: { limit: 10, offset: 5, total: 0 } }),
        )
      vi.stubGlobal('fetch', fetchMock)

      await listPages({ limit: 10, offset: 5 })

      const [url] = fetchMock.mock.calls[0]
      expect(url).toBe('http://localhost:3001/api/public/pages?limit=10&offset=5')
    })
  })

  describe('listBlogPosts', () => {
    it('calls /api/public/blog without query string when no args', async () => {
      const mockResponse = {
        data: [],
        pagination: { limit: 20, offset: 0, page: 1, total: 0 },
      }
      const fetchMock = vi.fn().mockResolvedValue(jsonResponse(200, mockResponse))
      vi.stubGlobal('fetch', fetchMock)

      const result = await listBlogPosts()

      expect(result).toEqual(mockResponse)
      const [url] = fetchMock.mock.calls[0]
      expect(url).toBe('http://localhost:3001/api/public/blog')
    })

    it('serializes page and limit as a query string', async () => {
      const fetchMock = vi.fn().mockResolvedValue(
        jsonResponse(200, {
          data: [],
          pagination: { limit: 12, offset: 12, page: 2, total: 0 },
        }),
      )
      vi.stubGlobal('fetch', fetchMock)

      await listBlogPosts({ page: 2, limit: 12 })

      const [url] = fetchMock.mock.calls[0]
      expect(url).toBe('http://localhost:3001/api/public/blog?limit=12&page=2')
    })

    it('allows passing only limit', async () => {
      const fetchMock = vi.fn().mockResolvedValue(
        jsonResponse(200, {
          data: [],
          pagination: { limit: 3, offset: 0, page: 1, total: 0 },
        }),
      )
      vi.stubGlobal('fetch', fetchMock)

      await listBlogPosts({ limit: 3 })

      const [url] = fetchMock.mock.calls[0]
      expect(url).toBe('http://localhost:3001/api/public/blog?limit=3')
    })
  })

  describe('getBlogPostBySlug', () => {
    it('calls /api/public/blog/:slug and unwraps data', async () => {
      const post = {
        id: 'bp1',
        slug: 'pochemu-plamya-sinee',
        title: 'Почему пламя синее',
        excerpt: 'Коротко о горении.',
        coverImageUrl: null,
        rubric: 'Опыты',
        blocks: [],
        metaTitle: null,
        metaDescription: null,
        ogImage: null,
        canonicalUrl: null,
        noindex: false,
        translations: {},
        isPublished: true,
        publishedAt: '2026-06-01T00:00:00.000Z',
        createdAt: '2026-05-01T00:00:00.000Z',
        updatedAt: '2026-06-02T00:00:00.000Z',
      }
      const fetchMock = vi.fn().mockResolvedValue(jsonResponse(200, { data: post }))
      vi.stubGlobal('fetch', fetchMock)

      const result = await getBlogPostBySlug('pochemu-plamya-sinee')

      expect(result).toEqual(post)
      const [url] = fetchMock.mock.calls[0]
      expect(url).toBe('http://localhost:3001/api/public/blog/pochemu-plamya-sinee')
    })

    it('URL-encodes the post slug', async () => {
      const fetchMock = vi.fn().mockResolvedValue(jsonResponse(200, { data: {} }))
      vi.stubGlobal('fetch', fetchMock)

      await getBlogPostBySlug('slug with spaces')

      const [url] = fetchMock.mock.calls[0]
      expect(url).toBe('http://localhost:3001/api/public/blog/slug%20with%20spaces')
    })

    it('throws ApiError on 404', async () => {
      vi.stubGlobal(
        'fetch',
        vi
          .fn()
          .mockResolvedValue(
            jsonResponse(
              404,
              { error: { code: 'blog_post_not_found', message: 'Not found' } },
              false,
            ),
          ),
      )

      await expect(getBlogPostBySlug('nope')).rejects.toMatchObject({
        status: 404,
        code: 'blog_post_not_found',
      })
    })
  })

  describe('getPublicSettings', () => {
    it('fetches /api/public/settings and unwraps the data envelope', async () => {
      const settings = {
        metrikaId: '12345',
        ga4Id: 'G-ABC',
        robotsTxt: 'User-agent: *\nAllow: /',
        llmsTxt: '',
        yandexWebmasterVerification: null,
        googleSiteVerification: null,
      }
      const fetchMock = vi.fn().mockResolvedValue(jsonResponse(200, { data: settings }))
      vi.stubGlobal('fetch', fetchMock)

      const result = await getPublicSettings()

      expect(result).toEqual(settings)
      const [url, init] = fetchMock.mock.calls[0]
      expect(url).toBe('http://localhost:3001/api/public/settings')
      expect(init?.cache).toBeUndefined()
    })

    it('fresh — мимо HTTP-кеша браузера (у ответа max-age=60)', async () => {
      const fetchMock = vi.fn().mockResolvedValue(jsonResponse(200, { data: {} }))
      vi.stubGlobal('fetch', fetchMock)

      await getPublicSettings({ fresh: true })

      const [url, init] = fetchMock.mock.calls[0]
      expect(url).toBe('http://localhost:3001/api/public/settings')
      expect(init.cache).toBe('no-store')
    })
  })

  describe('submitCheckout', () => {
    const payload = {
      items: [{ productId: 'p1', quantity: 2 }],
      customer: { name: 'Мария', phone: '+79123456789' },
      delivery: {
        method: 'cdek_pvz' as const,
        cityCode: 44,
        deliveryPointCode: 'MSK1',
        address: 'Москва',
      },
    }

    it('POSTs /api/checkout with the Idempotency-Key header and unwraps data', async () => {
      const fetchMock = vi
        .fn()
        .mockResolvedValue(
          jsonResponse(201, { data: { orderNumber: 'XM-2026-00001', paymentUrl: null } }),
        )
      vi.stubGlobal('fetch', fetchMock)

      const result = await submitCheckout(payload, 'key-123')

      expect(result).toEqual({ orderNumber: 'XM-2026-00001', paymentUrl: null })
      const [url, init] = fetchMock.mock.calls[0]
      expect(url).toBe('http://localhost:3001/api/checkout')
      expect(init.method).toBe('POST')
      expect(init.headers).toEqual(
        expect.objectContaining({
          'content-type': 'application/json',
          'Idempotency-Key': 'key-123',
        }),
      )
      expect(JSON.parse(init.body)).toEqual(payload)
    })

    it('throws ApiError with the server code on 409', async () => {
      const fetchMock = vi.fn().mockResolvedValue(
        jsonResponse(409, {
          error: { code: 'out_of_stock', message: 'Некоторые товары закончились' },
        }),
      )
      vi.stubGlobal('fetch', fetchMock)

      await expect(submitCheckout(payload, 'key-123')).rejects.toMatchObject({
        status: 409,
        code: 'out_of_stock',
      })
    })
  })

  describe('getOrderStatus', () => {
    it('fetches the public status endpoint with cache disabled', async () => {
      const status = {
        orderNumber: 'XM-2026-00001',
        status: 'pending',
        totalRub: 3399,
        paymentProvider: 'manual',
        createdAt: '2026-07-01T00:00:00.000Z',
        paidAt: null,
      }
      const fetchMock = vi.fn().mockResolvedValue(jsonResponse(200, { data: status }))
      vi.stubGlobal('fetch', fetchMock)

      const result = await getOrderStatus('XM-2026-00001')

      expect(result).toEqual(status)
      const [url, init] = fetchMock.mock.calls[0]
      expect(url).toBe('http://localhost:3001/api/public/orders/XM-2026-00001/status')
      expect(init.cache).toBe('no-store')
    })

    it('throws ApiError 404 for an unknown order', async () => {
      const fetchMock = vi
        .fn()
        .mockResolvedValue(
          jsonResponse(404, { error: { code: 'order_not_found', message: 'Заказ не найден' } }),
        )
      vi.stubGlobal('fetch', fetchMock)

      await expect(getOrderStatus('XM-0000-00000')).rejects.toMatchObject({
        status: 404,
        code: 'order_not_found',
      })
    })
  })

  describe('searchCatalog', () => {
    it('unwraps the data envelope and URL-encodes the query', async () => {
      const payload = {
        products: [{ slug: 'himichka-30', name: 'Химичка 3.0', priceRub: 1500, image: null }],
        posts: [{ slug: 'sky', title: 'Почему небо голубое' }],
      }
      const fetchMock = vi.fn().mockResolvedValue(jsonResponse(200, { data: payload }))
      vi.stubGlobal('fetch', fetchMock)

      const result = await searchCatalog('химич')

      expect(result).toEqual(payload)
      const [url, init] = fetchMock.mock.calls[0]
      expect(url).toBe(`http://localhost:3001/api/public/search?q=${encodeURIComponent('химич')}`)
      // Header search must never serve a cached snapshot.
      expect(init.cache).toBe('no-store')
    })

    it('forwards an AbortSignal so stale requests can be cancelled', async () => {
      const fetchMock = vi
        .fn()
        .mockResolvedValue(jsonResponse(200, { data: { products: [], posts: [] } }))
      vi.stubGlobal('fetch', fetchMock)
      const controller = new AbortController()

      await searchCatalog('набор', { signal: controller.signal })

      const [, init] = fetchMock.mock.calls[0]
      expect(init.signal).toBe(controller.signal)
    })
  })
})

describe('API base resolution', () => {
  const ORIGINAL_API_URL = process.env.API_URL
  const ORIGINAL_PUBLIC_API_URL = process.env.NEXT_PUBLIC_API_URL

  afterEach(() => {
    if (ORIGINAL_API_URL == null) delete process.env.API_URL
    else process.env.API_URL = ORIGINAL_API_URL
    if (ORIGINAL_PUBLIC_API_URL == null) delete process.env.NEXT_PUBLIC_API_URL
    else process.env.NEXT_PUBLIC_API_URL = ORIGINAL_PUBLIC_API_URL
    vi.resetModules()
  })

  async function fetchedUrlWith(env: Record<string, string | undefined>) {
    for (const [key, value] of Object.entries(env)) {
      if (value == null) delete process.env[key]
      else process.env[key] = value
    }
    vi.resetModules()
    const fetchMock = vi
      .fn()
      .mockResolvedValue(
        jsonResponse(200, { data: [], pagination: { limit: 1, offset: 0, total: 0 } }),
      )
    vi.stubGlobal('fetch', fetchMock)
    const { listPublishedProducts: list } = await import('./api')
    await list({ limit: 1 })
    return String(fetchMock.mock.calls[0][0])
  }

  it('prefers the server-only API_URL so SSR/ISR can reach the api container directly', async () => {
    const url = await fetchedUrlWith({
      API_URL: 'http://ximishop-api:3001',
      NEXT_PUBLIC_API_URL: 'https://new.ximi4ka.ru',
    })
    expect(url.startsWith('http://ximishop-api:3001/')).toBe(true)
  })

  it('falls back to the public URL when API_URL is unset (browser bundles)', async () => {
    const url = await fetchedUrlWith({
      API_URL: undefined,
      NEXT_PUBLIC_API_URL: 'https://new.ximi4ka.ru',
    })
    expect(url.startsWith('https://new.ximi4ka.ru/')).toBe(true)
  })
})

describe('quoteShipping', () => {
  it('шлёт корзину и адрес на расчёт доставки и отдаёт data', async () => {
    const data = {
      subtotalRub: 1000,
      packages: [],
      quote: null,
      tariffs: { pvz: 136, courier: 137 },
    }
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(200, { data }))
    vi.stubGlobal('fetch', fetchMock)
    const { quoteShipping } = await import('./api')

    const result = await quoteShipping({ items: [{ productId: 'p1', quantity: 2 }] })

    expect(result).toEqual(data)
    const [url, init] = fetchMock.mock.calls[0]
    expect(String(url)).toMatch(/\/api\/public\/shipping\/quote$/)
    expect(init.method).toBe('POST')
    expect(JSON.parse(init.body)).toEqual({ items: [{ productId: 'p1', quantity: 2 }] })
  })
})

describe('cdekWidgetServicePath', () => {
  it('ведёт на прокси виджета с целой суммой корзины', async () => {
    const { cdekWidgetServicePath } = await import('./api')
    expect(cdekWidgetServicePath(2999.6)).toMatch(/\/api\/public\/cdek\/widget\?subtotal=3000$/)
  })
})

describe('СДЭК: подсказки городов и пункты', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('кодирует запрос, не берёт из кеша и передаёт сигнал отмены', async () => {
    const cities = [{ code: 44, name: 'Москва', fullName: 'Москва, Россия' }]
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(200, { data: cities }))
    vi.stubGlobal('fetch', fetchMock)
    const controller = new AbortController()

    expect(await suggestCdekCities('Моск', { signal: controller.signal })).toEqual(cities)

    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe(`http://localhost:3001/api/public/cdek/cities?q=${encodeURIComponent('Моск')}`)
    expect(init.cache).toBe('no-store')
    expect(init.signal).toBe(controller.signal)
  })

  it('502 — ApiError с кодом cdek_unavailable', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        jsonResponse(502, {
          error: { code: 'cdek_unavailable', message: 'СДЭК временно недоступен' },
        }),
      ),
    )
    await expect(suggestCdekCities('Моск')).rejects.toMatchObject({
      status: 502,
      code: 'cdek_unavailable',
    })
  })

  it('getCdekPoints: код города в query, без кеша, с отменой', async () => {
    const payload = { city: { code: 44, name: 'Москва', location: [37.6, 55.7] }, points: [] }
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(200, { data: payload }))
    vi.stubGlobal('fetch', fetchMock)
    const controller = new AbortController()

    expect(await getCdekPoints(44, { signal: controller.signal })).toEqual(payload)

    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('http://localhost:3001/api/public/cdek/points?cityCode=44')
    expect(init.cache).toBe('no-store')
    expect(init.signal).toBe(controller.signal)
  })

  describe('roulette', () => {
    it('getRouletteMe: GET /api/public/roulette/me с cookie, no-store, разворачивает data', async () => {
      const me = { rouletteEnabled: true, spin: null }
      const fetchMock = vi.fn().mockResolvedValue(jsonResponse(200, { data: me }))
      vi.stubGlobal('fetch', fetchMock)
      await expect(getRouletteMe()).resolves.toEqual(me)
      const [url, init] = fetchMock.mock.calls[0]
      expect(url).toMatch(/\/api\/public\/roulette\/me$/)
      expect(init.credentials).toBe('include')
      expect(init.cache).toBe('no-store')
      expect(init.method).toBeUndefined()
    })

    it('spinRoulette: POST /api/public/roulette/spin с cookie, no-store, разворачивает data', async () => {
      const spin = { winIndex: 44 }
      const fetchMock = vi.fn().mockResolvedValue(jsonResponse(200, { data: spin }))
      vi.stubGlobal('fetch', fetchMock)
      await expect(spinRoulette()).resolves.toEqual(spin)
      const [url, init] = fetchMock.mock.calls[0]
      expect(url).toMatch(/\/api\/public\/roulette\/spin$/)
      expect(init.method).toBe('POST')
      expect(init.credentials).toBe('include')
      expect(init.cache).toBe('no-store')
      // api пускает спин только с этим заголовком (защита от запросов с чужих сайтов)
      expect(init.headers['X-Roulette']).toBe('1')
    })

    it('spinRoulette: ошибка api — ApiError со status, code и русским message', async () => {
      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue(
          jsonResponse(429, {
            error: { code: 'rate_limited', message: 'Слишком много попыток' },
          }),
        ),
      )
      const err = await spinRoulette().catch((e: unknown) => e)
      expect(err).toBeInstanceOf(ApiError)
      expect(err).toMatchObject({
        status: 429,
        code: 'rate_limited',
        message: 'Слишком много попыток',
      })
    })
  })
})
