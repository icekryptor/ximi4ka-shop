import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { readdirSync, statSync } from 'node:fs'
import path from 'node:path'
import { NextRequest } from 'next/server'
import { unstable_doesMiddlewareMatch } from 'next/experimental/testing/server'
import { middleware, matchRedirect, config, __resetCache } from './middleware'

// Light-weight unit tests for the edge middleware. We exercise the
// exported function directly with a NextRequest; the Next runtime isn't
// actually booted (that would require a full e2e test). The goals:
//   - excluded prefixes (admin, api, _next, uploads) never redirect
//   - unknown paths fall through to NextResponse.next()
//   - matching paths produce a redirect with the configured status
//   - the hit endpoint is pinged fire-and-forget

function makeRequest(pathname: string): NextRequest {
  return new NextRequest(new URL(`http://localhost:3000${pathname}`))
}

describe('redirect middleware', () => {
  const fetchMock = vi.fn<typeof fetch>()
  const originalFetch = global.fetch

  beforeEach(() => {
    global.fetch = fetchMock as unknown as typeof fetch
    fetchMock.mockReset()
    __resetCache()
    process.env.NEXT_PUBLIC_API_URL = 'http://api.test'
  })

  afterEach(() => {
    global.fetch = originalFetch
    delete process.env.NEXT_PUBLIC_API_URL
    delete process.env.API_URL
  })

  it('skips admin paths without calling the API', async () => {
    const res = await middleware(makeRequest('/admin/redirects'))
    // NextResponse.next() passes through — no Location header.
    expect(res.headers.get('location')).toBeNull()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('skips /api paths without calling the API', async () => {
    const res = await middleware(makeRequest('/api/public/products'))
    expect(res.headers.get('location')).toBeNull()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('skips /fonts/* without locale-rewriting (so /fonts/foo.woff2 hits the static handler)', async () => {
    const res = await middleware(makeRequest('/fonts/onest/onest-latin.woff2'))
    expect(res.headers.get('x-middleware-rewrite')).toBeNull()
    expect(res.headers.get('location')).toBeNull()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  // Картинки из web/public лежат под /img: без исключения /img/categories/kits-oge.webp
  // уехал бы в /ru/img/… (а /categories/… — вообще в роут страницы категории),
  // и next/image получил бы HTML 404 вместо картинки.
  it('skips /img/* without locale-rewriting (so public images hit the static handler)', async () => {
    const res = await middleware(makeRequest('/img/categories/kits-oge.webp'))
    expect(res.headers.get('x-middleware-rewrite')).toBeNull()
    expect(res.headers.get('location')).toBeNull()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('does not treat /imgs-like prefixes as the static /img folder', async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ data: [] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    )
    const res = await middleware(makeRequest('/imgs'))
    expect(res.headers.get('x-middleware-rewrite')).toContain('/ru/imgs')
  })

  it('skips /_next, /uploads, /favicon.ico', async () => {
    for (const p of ['/_next/static/foo', '/uploads/x.jpg', '/favicon.ico']) {
      const res = await middleware(makeRequest(p))
      expect(res.headers.get('location')).toBeNull()
    }
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('fetches the redirects list and falls through to a locale rewrite on no match', async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ data: [] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    )
    const res = await middleware(makeRequest('/some-page'))
    // No Location (it's a rewrite, not a redirect) but the rewrite
    // header carries the internal URL for debugging.
    expect(res.headers.get('location')).toBeNull()
    expect(fetchMock).toHaveBeenCalledOnce()
    expect(String(fetchMock.mock.calls[0][0])).toContain('http://api.test/api/public/redirects')
    // Rewrote to /ru/some-page internally.
    expect(res.headers.get('x-middleware-rewrite')).toContain('/ru/some-page')
  })

  it('redirects matching path with the configured status and posts a hit', async () => {
    fetchMock.mockImplementation(async (input) => {
      const url = String(input)
      if (url.includes('/api/public/redirects') && !url.includes('/hit')) {
        return new Response(
          JSON.stringify({
            data: [
              {
                id: 'redirect-1',
                fromPath: '/old-path',
                toPath: '/new-path',
                statusCode: 301,
              },
            ],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        )
      }
      return new Response(null, { status: 204 })
    })

    const res = await middleware(makeRequest('/old-path'))
    expect(res.status).toBe(301)
    expect(res.headers.get('location')).toBe('http://localhost:3000/new-path')

    // Fire-and-forget hit. The call is dispatched but not awaited, so we
    // wait one microtask tick for it to enter the fetch mock.
    await Promise.resolve()
    const hitCall = fetchMock.mock.calls.find((c) =>
      String(c[0]).includes('/api/public/redirects/redirect-1/hit'),
    )
    expect(hitCall).toBeDefined()
    expect(hitCall?.[1]?.method).toBe('POST')
  })

  it('supports absolute http(s) to_path as-is', async () => {
    fetchMock.mockImplementation(async (input) => {
      const url = String(input)
      if (url.endsWith('/api/public/redirects')) {
        return new Response(
          JSON.stringify({
            data: [
              {
                id: 'redirect-2',
                fromPath: '/ext',
                toPath: 'https://example.com/landing',
                statusCode: 302,
              },
            ],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        )
      }
      return new Response(null, { status: 204 })
    })
    const res = await middleware(makeRequest('/ext'))
    expect(res.status).toBe(302)
    expect(res.headers.get('location')).toBe('https://example.com/landing')
  })

  it('skips locale rewrite for /robots.txt, /sitemap.xml, /yml.xml, /turbo.xml, /blog/rss.xml, /llms.txt, /amp/*', async () => {
    for (const p of [
      '/robots.txt',
      '/sitemap.xml',
      '/yml.xml',
      '/turbo.xml',
      '/blog/rss.xml',
      '/llms.txt',
      '/amp/product/foo',
    ]) {
      const res = await middleware(makeRequest(p))
      expect(res.headers.get('x-middleware-rewrite')).toBeNull()
      expect(res.headers.get('location')).toBeNull()
    }
    // None of those should have hit the redirects endpoint either.
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('skips locale rewrite for the Yandex.Webmaster verification file in the root', async () => {
    const res = await middleware(makeRequest('/yandex_376808ffe98ea97c.html'))
    expect(res.headers.get('x-middleware-rewrite')).toBeNull()
    expect(res.headers.get('location')).toBeNull()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('still locale-rewrites /blog pages (only the feed is excluded)', async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ data: [] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    )
    const res = await middleware(makeRequest('/blog/pochemu-plamya-sinee'))
    expect(res.headers.get('x-middleware-rewrite')).toContain('/ru/blog/pochemu-plamya-sinee')
  })

  it('rewrites unprefixed requests internally to /ru (invisible to user)', async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ data: [] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    )
    const res = await middleware(makeRequest('/product/foo'))
    // Rewrite, not redirect — no Location, but x-middleware-rewrite set.
    expect(res.headers.get('location')).toBeNull()
    expect(res.headers.get('x-middleware-rewrite')).toContain('/ru/product/foo')
  })

  it('rewrites the root path to /ru', async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ data: [] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    )
    const res = await middleware(makeRequest('/'))
    expect(res.headers.get('x-middleware-rewrite')).toContain('/ru')
  })

  it('passes through /en-prefixed URLs without rewriting', async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ data: [] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    )
    const res = await middleware(makeRequest('/en/product/foo'))
    // No rewrite header — Next sees the /en prefix and routes to [locale].
    expect(res.headers.get('x-middleware-rewrite')).toBeNull()
    expect(res.headers.get('location')).toBeNull()
  })

  // ---- /ru/... → /... (дубли страниц) --------------------------------------
  //
  // RU живёт без префикса (внутренний rewrite на /ru/...), поэтому прямой
  // заход на /ru/... отдавал бы тот же контент вторым URL. Уводим 308-м на
  // URL без префикса, до обращения к таблице редиректов API.

  it.each([
    ['/ru', 'http://localhost:3000/'],
    ['/ru/', 'http://localhost:3000/'],
    ['/ru/product/foo', 'http://localhost:3000/product/foo'],
    ['/ru/blog', 'http://localhost:3000/blog'],
    ['/ru/blog?page=2', 'http://localhost:3000/blog?page=2'],
    ['/ru/catalog?sort=price&page=3', 'http://localhost:3000/catalog?sort=price&page=3'],
  ])('redirects %s to the unprefixed URL with 308 (%s)', async (from, to) => {
    const res = await middleware(makeRequest(from))
    expect(res.status).toBe(308)
    expect(res.headers.get('location')).toBe(to)
    // Без rewrite и без похода в API: цикл с внутренним /ru/... исключён.
    expect(res.headers.get('x-middleware-rewrite')).toBeNull()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('does not turn /ru// into a protocol-relative (off-site) redirect', async () => {
    const res = await middleware(makeRequest('/ru//evil.example'))
    expect(res.status).toBe(308)
    expect(new URL(res.headers.get('location') ?? '').origin).toBe('http://localhost:3000')
  })

  it('does not treat /ru-like first segments as the ru locale', async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ data: [] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    )
    const res = await middleware(makeRequest('/rubrics'))
    expect(res.headers.get('location')).toBeNull()
    expect(res.headers.get('x-middleware-rewrite')).toContain('/ru/rubrics')
  })

  it('leaves /ru-looking paths under excluded prefixes alone', async () => {
    const res = await middleware(makeRequest('/admin/ru/foo'))
    expect(res.headers.get('location')).toBeNull()
  })

  it('leaves /en URLs with query alone (no redirect, no rewrite)', async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ data: [] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    )
    const res = await middleware(makeRequest('/en/blog/foo?x=1'))
    expect(res.headers.get('location')).toBeNull()
    expect(res.headers.get('x-middleware-rewrite')).toBeNull()
  })

  it('caches the list for 60s — second request within window does not re-fetch', async () => {
    fetchMock.mockImplementation(async (input) => {
      const url = String(input)
      if (url.endsWith('/api/public/redirects')) {
        return new Response(
          JSON.stringify({
            data: [
              {
                id: 'r1',
                fromPath: '/a',
                toPath: '/b',
                statusCode: 301,
              },
            ],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        )
      }
      return new Response(null, { status: 204 })
    })

    // First request populates the cache + dispatches a hit.
    await middleware(makeRequest('/a'))
    // Let the fire-and-forget hit fetch settle before we clear.
    await Promise.resolve()
    fetchMock.mockClear()

    // Second request (well within 60s) should NOT re-fetch the list. It
    // may still POST a hit, but no list GET should appear in the calls.
    await middleware(makeRequest('/a'))
    const listCall = fetchMock.mock.calls.find(
      (c) => String(c[0]).endsWith('/api/public/redirects') && !String(c[0]).includes('/hit'),
    )
    expect(listCall).toBeUndefined()
  })

  // ---- tproduct-id fallback -------------------------------------------------
  //
  // Tilda kept the numeric product id stable while slugs (and category
  // prefixes) drifted over the years; old URLs live on in search indexes and
  // external links. When no exact from_path matches, a /tproduct/<id> path
  // must still find the canonical redirect row by id.

  const tproductRedirects = [
    {
      id: 'r-nitrat',
      fromPath: '/catalog/reagents/tproduct/423044036992-nitrat-serebra',
      toPath: '/product/nitrat-serebra',
      statusCode: 301,
    },
    {
      id: 'r-himichka',
      fromPath: '/tproduct/279167718312-himichka-30',
      toPath: '/product/himichka-30',
      statusCode: 301,
    },
  ]

  it('redirects an old tproduct slug with a known id to the new product URL', async () => {
    fetchMock.mockImplementation(async (input) => {
      const url = String(input)
      if (url.endsWith('/api/public/redirects')) {
        return new Response(JSON.stringify({ data: tproductRedirects }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        })
      }
      return new Response(null, { status: 204 })
    })
    // Same id, different (historical) slug AND different category prefix.
    const res = await middleware(
      makeRequest('/catalog/react/tproduct/423044036992-nitrat-serebra-25g'),
    )
    expect(res.status).toBe(301)
    expect(res.headers.get('location')).toBe('http://localhost:3000/product/nitrat-serebra')
  })

  it('passes an unknown tproduct id through to the locale rewrite', async () => {
    fetchMock.mockImplementation(async (input) => {
      const url = String(input)
      if (url.endsWith('/api/public/redirects')) {
        return new Response(JSON.stringify({ data: tproductRedirects }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        })
      }
      return new Response(null, { status: 204 })
    })
    const res = await middleware(makeRequest('/tproduct/999999999999-neizvestnyi'))
    expect(res.headers.get('location')).toBeNull()
    expect(res.headers.get('x-middleware-rewrite')).toContain(
      '/ru/tproduct/999999999999-neizvestnyi',
    )
  })
})

// Рекламные метки (yclid, utm_*) переживают редирект со старых адресов: иначе
// объявление Директа, ведущее на старый Tilda-URL, теряет их по пути.
describe('redirect middleware: query сохраняется', () => {
  const fetchMock = vi.fn<typeof fetch>()
  const originalFetch = global.fetch

  function mockRedirects(items: Array<{ fromPath: string; toPath: string; statusCode?: number }>) {
    fetchMock.mockImplementation(async (input) => {
      const url = String(input)
      if (url.endsWith('/api/public/redirects')) {
        return new Response(
          JSON.stringify({
            data: items.map((r, i) => ({ id: `r-${i}`, statusCode: 301, ...r })),
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        )
      }
      return new Response(null, { status: 204 })
    })
  }

  beforeEach(() => {
    global.fetch = fetchMock as unknown as typeof fetch
    fetchMock.mockReset()
    __resetCache()
    process.env.NEXT_PUBLIC_API_URL = 'http://api.test'
  })

  afterEach(() => {
    global.fetch = originalFetch
    delete process.env.NEXT_PUBLIC_API_URL
    delete process.env.API_URL
  })

  it('относительный to_path: query запроса переносится как есть, повторы и кодировка целы', async () => {
    mockRedirects([{ fromPath: '/old-path', toPath: '/new-path' }])

    const res = await middleware(
      makeRequest('/old-path?yclid=123&utm_term=a&utm_term=b&q=%D1%85%D0%B8%D0%BC&r=a%26b'),
    )

    expect(res.status).toBe(301)
    expect(res.headers.get('location')).toBe(
      'http://localhost:3000/new-path?yclid=123&utm_term=a&utm_term=b&q=%D1%85%D0%B8%D0%BC&r=a%26b',
    )
  })

  it('свои параметры в to_path приоритетнее одноимённых из запроса, остальные добавляются', async () => {
    mockRedirects([{ fromPath: '/old-path', toPath: '/new?x=1&utm_source=catalog' }])

    const res = await middleware(makeRequest('/old-path?x=2&utm_source=yandex&yclid=9'))

    expect(res.headers.get('location')).toBe(
      'http://localhost:3000/new?x=1&utm_source=catalog&yclid=9',
    )
  })

  it.each(['https://ximi4ka.ru/new', 'https://new.ximi4ka.ru/new', 'https://www.ximi4ka.ru/new'])(
    'абсолютный to_path на свой домен (%s) тоже получает query',
    async (toPath) => {
      mockRedirects([{ fromPath: '/old-path', toPath }])

      const res = await middleware(makeRequest('/old-path?yclid=5&utm_source=yandex'))

      expect(res.headers.get('location')).toBe(`${toPath}?yclid=5&utm_source=yandex`)
    },
  )

  it('чужой домен query не получает: метки и токены наружу не утекают', async () => {
    mockRedirects([{ fromPath: '/ext', toPath: 'https://example.com/landing' }])

    const res = await middleware(makeRequest('/ext?yclid=5&token=secret'))

    expect(res.headers.get('location')).toBe('https://example.com/landing')
  })

  it('похожий на свой домен чужой хост (ximi4ka.ru.evil.com) query не получает', async () => {
    mockRedirects([{ fromPath: '/ext', toPath: 'https://ximi4ka.ru.evil.com/x' }])

    const res = await middleware(makeRequest('/ext?yclid=5'))

    expect(res.headers.get('location')).toBe('https://ximi4ka.ru.evil.com/x')
  })

  it('протокол-независимый to_path на чужой хост (//evil.com) query не получает', async () => {
    mockRedirects([{ fromPath: '/ext', toPath: '//evil.com/x' }])

    const res = await middleware(makeRequest('/ext?yclid=5'))

    expect(res.headers.get('location')).toBe('http://evil.com/x')
  })

  it('старый tproduct-адрес с известным id: редирект по id тоже сохраняет query', async () => {
    mockRedirects([{ fromPath: '/tproduct/123-old-slug', toPath: '/product/kit' }])

    const res = await middleware(makeRequest('/catalog/tproduct/123-another?yclid=7'))

    expect(res.headers.get('location')).toBe('http://localhost:3000/product/kit?yclid=7')
  })

  it.each([
    ['userinfo', 'https://ximi4ka.ru@evil.com/x', 'https://ximi4ka.ru@evil.com/x'],
    ['обратный слэш', 'https://evil.com\\.ximi4ka.ru/x', 'https://evil.com/.ximi4ka.ru/x'],
    ['решётка в хосте', 'https://evil.com#.ximi4ka.ru/x', 'https://evil.com/#.ximi4ka.ru/x'],
  ])('хост-обманка (%s) query не получает', async (_name, toPath, location) => {
    mockRedirects([{ fromPath: '/ext', toPath }])

    const res = await middleware(makeRequest('/ext?yclid=5'))

    expect(res.headers.get('location')).toBe(location)
  })

  it('фрагмент to_path остаётся после query', async () => {
    mockRedirects([{ fromPath: '/old-path', toPath: '/new#section' }])

    const res = await middleware(makeRequest('/old-path?yclid=1'))

    expect(res.headers.get('location')).toBe('http://localhost:3000/new?yclid=1#section')
  })

  it('ключ запроса с %-кодированием считается тем же ключом, что и в to_path', async () => {
    mockRedirects([{ fromPath: '/old-path', toPath: '/new?utm_source=catalog' }])

    const res = await middleware(makeRequest('/old-path?%75tm_source=yandex&yclid=1'))

    expect(res.headers.get('location')).toBe('http://localhost:3000/new?utm_source=catalog&yclid=1')
  })

  it('абсолютный to_path на хост самого запроса получает query', async () => {
    mockRedirects([{ fromPath: '/old-path', toPath: 'http://localhost:3000/new' }])

    const res = await middleware(makeRequest('/old-path?yclid=1'))

    expect(res.headers.get('location')).toBe('http://localhost:3000/new?yclid=1')
  })

  it('хост с завершающей точкой (ximi4ka.ru.) тоже свой', async () => {
    mockRedirects([{ fromPath: '/old-path', toPath: 'https://ximi4ka.ru./new' }])

    const res = await middleware(makeRequest('/old-path?yclid=1'))

    expect(res.headers.get('location')).toBe('https://ximi4ka.ru./new?yclid=1')
  })

  it('без query адрес не меняется, лишнего «?» нет', async () => {
    mockRedirects([{ fromPath: '/old-path', toPath: '/new-path' }])

    const res = await middleware(makeRequest('/old-path'))

    expect(res.headers.get('location')).toBe('http://localhost:3000/new-path')
  })
})

describe('matchRedirect (tproduct-id fallback)', () => {
  const items = [
    {
      id: 'r-nitrat',
      fromPath: '/catalog/reagents/tproduct/423044036992-nitrat-serebra',
      toPath: '/product/nitrat-serebra',
      statusCode: 301,
    },
    {
      id: 'r-himichka',
      fromPath: '/tproduct/279167718312-himichka-30',
      toPath: '/product/himichka-30',
      statusCode: 301,
    },
    {
      id: 'r-alias',
      fromPath: '/tproduct/423044036992-staraya-stranitsa',
      toPath: '/product/special-landing',
      statusCode: 302,
    },
  ]

  it('prefers an exact from_path match over the id fallback', () => {
    expect(matchRedirect(items, '/tproduct/423044036992-staraya-stranitsa')?.id).toBe('r-alias')
    expect(matchRedirect(items, '/catalog/reagents/tproduct/423044036992-nitrat-serebra')?.id).toBe(
      'r-nitrat',
    )
  })

  it('matches by numeric id across historical slug and prefix variants', () => {
    for (const path of [
      '/tproduct/423044036992-nitrat-serebra-old',
      '/catalog/tproduct/423044036992-drugoi-slug',
      '/catalog/reagents/tproduct/423044036992',
      '/reagents/tproduct/423044036992-eshchyo-odin',
    ]) {
      expect(matchRedirect(items, path)?.id).toBe('r-nitrat')
    }
    expect(matchRedirect(items, '/tproduct/279167718312')?.id).toBe('r-himichka')
  })

  it('does not fall back for non-tproduct or malformed paths', () => {
    expect(matchRedirect(items, '/product/423044036992-nitrat-serebra')).toBeUndefined()
    expect(matchRedirect(items, '/tproduct/notanumber-slug')).toBeUndefined()
    expect(matchRedirect(items, '/blog/tproduct/423044036992-x')).toBeUndefined()
    expect(matchRedirect(items, '/tproduct/999999999999-unknown')).toBeUndefined()
  })
})

describe('middleware matcher', () => {
  // Next отдаёт иконки из app/ по корневым путям. Если matcher их захватит,
  // middleware перепишет /icon.png на /ru/icon.png и браузер получит 404.
  const matcher = new RegExp(`^${config.matcher[0]}$`)

  it.each(['/favicon.ico', '/icon.png', '/apple-icon.png'])('does not intercept %s', (path) => {
    expect(matcher.test(path)).toBe(false)
  })

  it('still intercepts regular pages', () => {
    expect(matcher.test('/catalog')).toBe(true)
  })
})

describe('files from web/public', () => {
  // Middleware в Next работает раньше, чем отдача файлов из public/. Если файл
  // не исключён, локальный rewrite превращает /logo-himichka.svg в
  // /ru/logo-himichka.svg, и вместо логотипа из JSON-LD приходит 404.
  const publicDir = path.join(__dirname, 'public')
  // Скрытые файлы (.DS_Store от Finder) в git не попадают — пропускаем их.
  const publicFiles = readdirSync(publicDir, { recursive: true, encoding: 'utf8' })
    .filter((rel) => !path.basename(rel).startsWith('.'))
    .filter((rel) => statSync(path.join(publicDir, rel)).isFile())
    .map((rel) => `/${rel.split(path.sep).join('/')}`)

  const fetchMock = vi.fn<typeof fetch>()
  const originalFetch = global.fetch

  beforeEach(() => {
    global.fetch = fetchMock as unknown as typeof fetch
    fetchMock.mockReset()
    __resetCache()
  })

  afterEach(() => {
    global.fetch = originalFetch
  })

  it('finds the logo used in JSON-LD', () => {
    expect(publicFiles).toContain('/logo-himichka.svg')
  })

  it.each(publicFiles)('matcher does not intercept %s', (url) => {
    expect(unstable_doesMiddlewareMatch({ config, url })).toBe(false)
  })

  it.each(publicFiles)('middleware leaves %s to the static handler', async (url) => {
    const res = await middleware(makeRequest(url))
    expect(res.headers.get('x-middleware-rewrite')).toBeNull()
    expect(res.headers.get('location')).toBeNull()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('still runs middleware for pages and old Tilda .html addresses', () => {
    expect(unstable_doesMiddlewareMatch({ config, url: '/catalog' })).toBe(true)
    expect(unstable_doesMiddlewareMatch({ config, url: '/page131110046.html' })).toBe(true)
  })
})
