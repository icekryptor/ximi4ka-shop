import type {
  BlogPost,
  CdekCity,
  CdekCityPoints,
  CheckoutRequest,
  CheckoutResponse,
  MaterialLeadRequest,
  DeliveryQuote,
  QuoteDestination,
  ShippingPackage,
  Page,
  Product,
  ProductCategory,
  PublicOrderStatus,
  SearchResult,
  PublicYandexPay,
  PublicCloudPayments,
} from '@ximi4ka-shop/shared'
import type { RetryPaymentMethod } from '@ximi4ka-shop/shared/types/order'
import type { DeliveryDates } from '@ximi4ka-shop/shared/types/deliveryDates'
import type { PublicCoins } from '@ximi4ka-shop/shared/types/coins'
import type { GiftAddon } from '@ximi4ka-shop/shared/types/giftAddons'
import type { RouletteMe, RouletteSpinView } from '@ximi4ka-shop/shared/types/roulette'

// Two audiences, two origins. The browser must use the public origin
// (NEXT_PUBLIC_API_URL, inlined at build time). Server-side rendering — build,
// ISR revalidation, RSC requests — runs inside the web container and can reach
// the api container directly over the docker network via API_URL, which also
// keeps SSR working before the DNS cutover, while the public hostname still
// points at the old deployment. Same pattern as lib/adminAuth.ts.
const API_BASE = process.env.API_URL ?? process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001'

// Адрес api, видимый из браузера: сюда ходит виджет СДЭК напрямую.
const PUBLIC_API_BASE = (process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001').replace(
  /\/$/,
  '',
)

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: unknown,
  ) {
    super(message)
    this.name = 'ApiError'
  }
}

export interface Paginated<T> {
  data: T[]
  pagination: { limit: number; offset: number; total: number }
}

interface DataEnvelope<T> {
  data: T
}

async function request<T>(path: string, init?: RequestInit, base: string = API_BASE): Promise<T> {
  const url = `${base}${path}`
  const res = await fetch(url, {
    ...init,
    headers: {
      'content-type': 'application/json',
      ...(init?.headers ?? {}),
    },
  })

  if (!res.ok) {
    let code = 'unknown'
    let message = `Request failed with status ${res.status}`
    let details: unknown
    try {
      const body = (await res.json()) as {
        error?: { code?: string; message?: string; details?: unknown }
      }
      if (body?.error) {
        code = body.error.code ?? code
        message = body.error.message ?? message
        details = body.error.details
      }
    } catch {
      // Response body wasn't JSON; fall through with defaults.
    }
    throw new ApiError(res.status, code, message, details)
  }

  return (await res.json()) as T
}

function buildListQuery(opts: { limit?: number; offset?: number }): string {
  const params = new URLSearchParams()
  if (opts.limit != null) params.set('limit', String(opts.limit))
  if (opts.offset != null) params.set('offset', String(opts.offset))
  const qs = params.toString()
  return qs ? `?${qs}` : ''
}

// ---------- Products (public) ----------

// Server-augmented shape returned when the caller passes `include: 'categories'`.
// The base Product type stays unchanged so all existing consumers still
// compile; YML/feed code that needs categoryIds narrows via this alias.
export type ProductWithCategories = Product & { categoryIds: string[] }

export async function listPublishedProducts(
  opts: { limit?: number; offset?: number; include?: 'categories' | 'categories,shipping' } = {},
): Promise<Paginated<Product>> {
  const params = new URLSearchParams()
  if (opts.limit != null) params.set('limit', String(opts.limit))
  if (opts.offset != null) params.set('offset', String(opts.offset))
  if (opts.include) params.set('include', opts.include)
  const qs = params.toString()
  return request<Paginated<Product>>(`/api/public/products${qs ? `?${qs}` : ''}`)
}

export async function getPublishedProduct(slug: string): Promise<Product> {
  const body = await request<DataEnvelope<Product>>(
    `/api/public/products/${encodeURIComponent(slug)}`,
  )
  return body.data
}

/** Добавки к заказу (открытка, упаковка): только опубликованные и в наличии. */
export async function getGiftAddons(): Promise<GiftAddon[]> {
  const body = await request<DataEnvelope<GiftAddon[]>>('/api/public/gift-addons')
  return body.data
}

// ---------- Categories (public) ----------

export async function listCategories(
  opts: { limit?: number; offset?: number } = {},
): Promise<Paginated<ProductCategory>> {
  return request<Paginated<ProductCategory>>(`/api/public/categories${buildListQuery(opts)}`)
}

export async function getCategory(slug: string): Promise<ProductCategory> {
  const body = await request<DataEnvelope<ProductCategory>>(
    `/api/public/categories/${encodeURIComponent(slug)}`,
  )
  return body.data
}

export async function listProductsByCategory(
  categorySlug: string,
  opts: { limit?: number; offset?: number } = {},
): Promise<Paginated<Product>> {
  return request<Paginated<Product>>(
    `/api/public/categories/${encodeURIComponent(categorySlug)}/products${buildListQuery(opts)}`,
  )
}

// ---------- Pages (public) ----------

export async function getPage(slug: string): Promise<Page> {
  const body = await request<DataEnvelope<Page>>(`/api/public/pages/${encodeURIComponent(slug)}`)
  return body.data
}

export async function listPages(
  opts: { limit?: number; offset?: number } = {},
): Promise<Paginated<Page>> {
  return request<Paginated<Page>>(`/api/public/pages${buildListQuery(opts)}`)
}

// ---------- Blog (public) ----------

// The blog listing is page-based (?page=&limit=) rather than offset-based —
// the storefront renders numbered pagination. The API echoes the resolved
// page alongside the standard offset envelope.
export interface BlogListResponse {
  data: BlogPost[]
  pagination: { limit: number; offset: number; page: number; total: number }
}

export async function listBlogPosts(
  opts: { page?: number; limit?: number } = {},
): Promise<BlogListResponse> {
  const params = new URLSearchParams()
  if (opts.limit != null) params.set('limit', String(opts.limit))
  if (opts.page != null) params.set('page', String(opts.page))
  const qs = params.toString()
  return request<BlogListResponse>(`/api/public/blog${qs ? `?${qs}` : ''}`)
}

export async function getBlogPostBySlug(slug: string): Promise<BlogPost> {
  const body = await request<DataEnvelope<BlogPost>>(`/api/public/blog/${encodeURIComponent(slug)}`)
  return body.data
}

// ---------- Search (public) ----------

// Live header search. Returns compact product + blog-post matches. The API
// treats a query under 2 chars as empty, so callers can hit this on every
// keystroke; `signal` lets the header abort a stale request when the user
// keeps typing.
export async function searchCatalog(
  q: string,
  opts: { signal?: AbortSignal; scope?: 'wholesale' } = {},
): Promise<SearchResult> {
  const scope = opts.scope ? `&scope=${opts.scope}` : ''
  const body = await request<DataEnvelope<SearchResult>>(
    `/api/public/search?q=${encodeURIComponent(q)}${scope}`,
    { cache: 'no-store', signal: opts.signal },
  )
  return body.data
}

// Подсказки городов СДЭК для чекаута (GET /api/public/cdek/cities). signal
// отменяет устаревший запрос, пока покупатель печатает.
export async function suggestCdekCities(
  q: string,
  opts: { signal?: AbortSignal } = {},
): Promise<CdekCity[]> {
  const body = await request<DataEnvelope<CdekCity[]>>(
    `/api/public/cdek/cities?q=${encodeURIComponent(q)}`,
    { cache: 'no-store', signal: opts.signal },
  )
  return body.data
}

// Пункты выдачи города и его центр для карты (GET /api/public/cdek/points).
// signal отменяет запрос, если покупатель успел сменить город.
export async function getCdekPoints(
  cityCode: number,
  opts: { signal?: AbortSignal } = {},
): Promise<CdekCityPoints> {
  const body = await request<DataEnvelope<CdekCityPoints>>(
    `/api/public/cdek/points?cityCode=${cityCode}`,
    { cache: 'no-store', signal: opts.signal },
  )
  return body.data
}

// ---------- Checkout & orders (public) ----------

/**
 * Create an order from the cart. The Idempotency-Key makes retries safe:
 * a re-submit with the same key returns the order created by the first
 * successful attempt instead of creating a duplicate.
 */
export async function submitCheckout(
  payload: CheckoutRequest,
  idempotencyKey: string,
): Promise<CheckoutResponse> {
  const body = await request<DataEnvelope<CheckoutResponse>>(`/api/checkout`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Idempotency-Key': idempotencyKey },
    body: JSON.stringify(payload),
  })
  return body.data
}

/** Заявка на обучающие материалы со страницы /get_materials. */
export async function submitMaterialLead(payload: MaterialLeadRequest): Promise<{ id: string }> {
  const body = await request<DataEnvelope<{ id: string }>>(`/api/public/material-leads`, {
    method: 'POST',
    body: JSON.stringify(payload),
  })
  return body.data
}

export interface ShippingQuoteResponse {
  /** Товары по обычным ценам. */
  subtotalRub: number
  /** Оптовая скидка; порог бесплатной доставки — от subtotalRub − discountRub. */
  discountRub: number
  packages: ShippingPackage[]
  quote: DeliveryQuote | null
  tariffs: { pvz: number; courier: number }
}

// Расчёт доставки для корзины. Без destination — только сумма и места
// отправления (ими виджет СДЭК считает тарифы на карте); с destination —
// цена для покупателя по правилам сервера, та же, что попадёт в заказ.
export async function quoteShipping(payload: {
  items: Array<{ productId: string; quantity: number }>
  destination?: QuoteDestination
}): Promise<ShippingQuoteResponse> {
  const body = await request<DataEnvelope<ShippingQuoteResponse>>(`/api/public/shipping/quote`, {
    method: 'POST',
    body: JSON.stringify(payload),
  })
  return body.data
}

// Когда заказ приедет в город (чип с грузовиком). Без города — самый быстрый
// возможный срок; null — СДЭК не ответил.
export async function getDeliveryEta(cityCode?: number): Promise<DeliveryDates | null> {
  const query = cityCode ? `?cityCode=${cityCode}` : ''
  const body = await request<DataEnvelope<DeliveryDates | null>>(`/api/public/shipping/eta${query}`)
  return body.data
}

// Адрес прокси виджета СДЭК (api/src/routes/public/cdek-widget.ts). Сумма
// корзины в query — только чтобы карта показала 0 ₽ от порога бесплатной
// доставки; сколько заплатит покупатель, считает сервер.
export function cdekWidgetServicePath(subtotalRub: number): string {
  return `${PUBLIC_API_BASE}/api/public/cdek/widget?subtotal=${Math.max(0, Math.round(subtotalRub))}`
}

// token — секрет заказа из ссылки (?t=): с ним ответ содержит трек СДЭК.
export async function getOrderStatus(
  orderNumber: string,
  token?: string | null,
): Promise<PublicOrderStatus> {
  const qs = token ? `?t=${encodeURIComponent(token)}` : ''
  const body = await request<DataEnvelope<PublicOrderStatus>>(
    `/api/public/orders/${encodeURIComponent(orderNumber)}/status${qs}`,
    // The status page polls this endpoint while a payment is in flight —
    // never serve a cached snapshot.
    { cache: 'no-store' },
  )
  return body.data
}

// Повторная оплата заказа Т-Кассы со страницы заказа: ссылка на форму банка — живая
// прошлая или новая. Ошибки: 409 already_paid / payment_not_allowed, 503 payment_unavailable.
// method — способ из paymentOptions статуса; без него api оплатит тем же способом.
export async function retryOrderPayment(
  orderNumber: string,
  token: string,
  method?: RetryPaymentMethod,
): Promise<{ paymentUrl: string }> {
  const body = await request<DataEnvelope<{ paymentUrl: string }>>(
    `/api/public/orders/${encodeURIComponent(orderNumber)}/pay`,
    {
      method: 'POST',
      body: JSON.stringify(method ? { t: token, method } : { t: token }),
      cache: 'no-store',
    },
  )
  return body.data
}

// ---------- Public site settings ----------

export interface PublicTrustStripItem {
  icon: string
  label: string
}

export interface PublicTestimonial {
  quote: string
  author: string
  location: string
  rating?: number
}

export interface PublicSettings {
  metrikaId: string | null
  ga4Id: string | null
  robotsTxt: string
  llmsTxt: string
  yandexWebmasterVerification: string | null
  googleSiteVerification: string | null
  ymlShopName: string | null
  ymlCompany: string | null
  ymlUrl: string | null
  ymlCurrency: 'RUB' | 'RUR'
  ymlDeliveryNote: string | null
  headerPromoText: string | null
  trustStripItems: PublicTrustStripItem[]
  testimonials: PublicTestimonial[]
  /** Яндекс Пэй: null — недоступен; merchantId — только в боевом режиме. */
  yandexPay?: PublicYandexPay | null
  /** CloudPayments для блока ЕАЭС: null — недоступен. */
  cloudPayments?: PublicCloudPayments | null
  /** Химикоины: null — программа выключена. */
  coins?: PublicCoins | null
  rouletteEnabled?: boolean
}

// fresh — мимо HTTP-кеша браузера (у ответа max-age=60): перечитать после того, как
// способ оплаты выключили, пока покупатель был на чекауте.
export async function getPublicSettings(opts: { fresh?: boolean } = {}): Promise<PublicSettings> {
  const body = await request<DataEnvelope<PublicSettings>>(
    `/api/public/settings`,
    opts.fresh ? { cache: 'no-store' } : undefined,
  )
  return body.data
}

/**
 * CloudPayments в режиме «Тест» для вошедшего админа (чекаут с ?cp_test=1): процент
 * надбавки или null. Без сессии админки — ApiError 401.
 */
export async function getCloudPaymentsCheckoutPreview(): Promise<PublicCloudPayments | null> {
  const body = await request<DataEnvelope<PublicCloudPayments | null>>(
    `/api/admin/cloudpayments/checkout-preview`,
    { credentials: 'include', cache: 'no-store' },
  )
  return body.data
}

// ---------- Roulette (public, browser only) ----------

// ТОЛЬКО из браузера: на публичный адрес api (NEXT_PUBLIC_API_URL) с cookie. Из серверных
// компонентов, route handlers и server actions не вызывать — иначе req.ip будет адресом
// контейнера web и лимит «3 спина в сутки с IP» ударит по всем покупателям сразу.
export async function getRouletteMe(): Promise<RouletteMe> {
  const body = await request<DataEnvelope<RouletteMe>>(
    `/api/public/roulette/me`,
    { credentials: 'include', cache: 'no-store' },
    PUBLIC_API_BASE,
  )
  return body.data
}

/** Крутит рулетку. Ошибки: 404 (выключена), 409 roulette_browser_used, 429, 503 roulette_unavailable. */
export async function spinRoulette(): Promise<RouletteSpinView> {
  const body = await request<DataEnvelope<RouletteSpinView>>(
    `/api/public/roulette/spin`,
    {
      method: 'POST',
      credentials: 'include',
      cache: 'no-store',
      // api пускает спин только с этим заголовком: чужой сайт за посетителя не крутит.
      headers: { 'X-Roulette': '1' },
    },
    PUBLIC_API_BASE,
  )
  return body.data
}
