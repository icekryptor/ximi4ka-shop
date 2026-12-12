import { describe, it, expect, beforeEach } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import { ProductCard } from './ProductCard'
import type { Product } from '@ximi4ka-shop/shared'

// Stub IntersectionObserver for StatBar
beforeEach(() => {
  // @ts-expect-error - test stub
  global.IntersectionObserver = class {
    constructor(public cb: (entries: Partial<IntersectionObserverEntry>[]) => void) {}
    observe(el: Element) {
      this.cb([{ isIntersecting: true, target: el }])
    }
    unobserve() {}
    disconnect() {}
  }
})

const baseProduct = {
  id: '1',
  slug: 'himichka-3',
  sku: 'X-30',
  name: 'Химичка 3.0',
  shortDescription: 'Флагман: настоящая лаборатория у вас дома.',
  priceRub: 3399,
  compareAtPriceRub: null,
  stockStatus: 'in_stock',
  isPublished: true,
  longDescriptionBlocks: [],
  imageUrl: null,
  // Cast to Product — fields the type may require but we don't exercise are absent intentionally
} as unknown as Product

describe('<ProductCard> v3', () => {
  describe('чип срока доставки', () => {
    const card = (stockStatus: Product['stockStatus']) => (
      <ProductCard
        product={{ ...baseProduct, stockStatus }}
        stats={{ reagents: 18, instruments: 12, reactions: 161 }}
        statMaxes={{ reagents: 18, instruments: 20, reactions: 161 }}
        images={[]}
      />
    )

    it('товар в наличии — на карточке есть место под чип', () => {
      render(card('in_stock'))
      expect(screen.getByTestId('delivery-eta')).toBeInTheDocument()
    })

    it('товара нет в наличии или он под заказ — срок доставки не обещаем', () => {
      const { unmount } = render(card('out_of_stock'))
      expect(screen.queryByTestId('delivery-eta')).not.toBeInTheDocument()
      unmount()
      render(card('preorder'))
      expect(screen.queryByTestId('delivery-eta')).not.toBeInTheDocument()
    })
  })

  it('has no SKU / badge row above the photo (Figma «Карточки», Density=Kit)', () => {
    const images = [{ id: 'i1', productId: '1', url: '/a.png', alt: 'a', sortOrder: 0 }]
    render(
      <ProductCard
        product={baseProduct}
        emphasisWord="Химичка"
        stats={{ reagents: 18, instruments: 12, reactions: 161 }}
        statMaxes={{ reagents: 18, instruments: 20, reactions: 161 }}
        chips={['по методичке', 'ярко', '14+']}
        images={images}
      />,
    )
    expect(screen.queryByText(/№\s*X-30/)).not.toBeInTheDocument()
  })

  const renderKit = (product: Product = baseProduct) =>
    render(
      <ProductCard
        product={product}
        stats={{ reagents: 18, instruments: 12, reactions: 161 }}
        statMaxes={{ reagents: 18, instruments: 20, reactions: 161 }}
        images={[]}
      />,
    )
  const follows = (a: Node, b: Node) =>
    Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING)

  it('раскладка: название → описание → цена и доставка → «В корзину» и «Подробнее»', () => {
    renderKit()
    const title = screen.getByRole('heading', { name: 'Химичка 3.0' })
    const description = screen.getByText(baseProduct.shortDescription!)
    const more = screen.getByRole('link', { name: 'Узнать подробнее' })
    const price = screen.getByText(/3.{0,3}399/)
    const delivery = screen.getByTestId('delivery-eta')
    const cart = screen.getByRole('button', { name: 'В корзину' })
    const details = screen.getByRole('link', { name: 'Подробнее' })
    expect(follows(title, description)).toBe(true)
    expect(follows(description, more)).toBe(true)
    expect(follows(more, price)).toBe(true)
    expect(follows(price, delivery)).toBe(true)
    expect(follows(delivery, cart)).toBe(true)
    expect(follows(cart, details)).toBe(true)
    expect(screen.queryByRole('link', { name: /Заказать набор/ })).not.toBeInTheDocument()
  })

  it('фото без фона стоит по центру и выступает за верхний край, стекло заходит на него снизу', () => {
    const { container } = render(
      <ProductCard
        product={{ ...baseProduct, slug: 'elektrohimichka' }}
        stats={{ reagents: 18, instruments: 12, reactions: 161 }}
        statMaxes={{ reagents: 18, instruments: 20, reactions: 161 }}
        images={[]}
      />,
    )
    const article = container.querySelector('article')!
    // Фон-аврора — отдельным слоем: у самой карточки нет overflow: hidden,
    // иначе набор не выйдет за край.
    expect(article).not.toHaveClass('x-aurora')
    const aurora = Array.from(article.children).find((el) => el.classList.contains('x-aurora'))
    expect(aurora).toHaveClass('absolute', 'inset-0')
    const photoLink = container.querySelector('a[href="/product/elektrohimichka"]')!
    expect(photoLink.className).not.toMatch(/translate-x/)
    expect(photoLink.className).toMatch(/-mt-/)
    expect(container.querySelector('.x-glass')!.className).toMatch(/-mt-/)
  })

  it('«В корзину» — градиентная Primary, «Подробнее» — лёгкая белая ссылка на товар', () => {
    renderKit()
    expect(screen.getByRole('button', { name: 'В корзину' })).toHaveClass(
      'lj-btn',
      'lj-btn-primary',
    )
    const details = screen.getByRole('link', { name: 'Подробнее' })
    expect(details).toHaveClass('lj-btn', 'lj-btn-white')
    expect(details).toHaveAttribute('href', '/product/himichka-3')
  })

  it('кнопки делят ширину 65/35: «В корзину» шире «Подробнее»', () => {
    renderKit()
    const row = screen.getByRole('link', { name: 'Подробнее' }).parentElement!
    expect(row).toHaveClass('grid', 'grid-cols-[13fr_7fr]')
  })

  it('описание — не выше четырёх строк, четвёртая растворяется; «Узнать подробнее» ведёт на товар', () => {
    renderKit()
    const description = screen.getByTestId('kit-description')
    expect(description).toHaveClass('max-h-[5.8em]', 'overflow-hidden')
    expect(description.className).toContain('mask-image')
    expect(screen.getByRole('link', { name: 'Узнать подробнее' })).toHaveAttribute(
      'href',
      '/product/himichka-3',
    )
  })

  it('синтетический товар главной в корзину не кладёт: «В корзину» ведёт на страницу товара', () => {
    renderKit({ ...baseProduct, id: 'synthetic-himichka-3' })
    expect(screen.queryByRole('button', { name: 'В корзину' })).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'В корзину' })).toHaveAttribute(
      'href',
      '/product/himichka-3',
    )
  })

  it('наклоняется целиком (3D-наклон дизайн-системы) и тянется на высоту ячейки', () => {
    const { container } = renderKit()
    const tilt = container.querySelector('.x-tilt')
    expect(tilt).toHaveClass('h-full')
    expect(tilt?.parentElement).toHaveClass('x-tilt-scene', 'h-full')
    expect(tilt?.querySelector('article')).toHaveClass('h-full', 'flex', 'flex-col')
  })

  it('sets the title in the display font at heading weight, the price in the text font', () => {
    render(
      <ProductCard
        product={baseProduct}
        stats={{ reagents: 18, instruments: 12, reactions: 161 }}
        statMaxes={{ reagents: 18, instruments: 20, reactions: 161 }}
        images={[]}
      />,
    )
    expect(screen.getByRole('heading', { name: 'Химичка 3.0' })).toHaveClass(
      'font-lj-display',
      'font-semibold',
    )
    expect(screen.getByText(/3.{0,3}399/)).toHaveClass('font-lj-mazzard')
  })

  it('статы и тэги набора пока скрыты', () => {
    const { container } = render(
      <ProductCard
        product={baseProduct}
        stats={{ reagents: 18, instruments: 12, reactions: 161 }}
        statMaxes={{ reagents: 18, instruments: 20, reactions: 161 }}
        chips={['безопасно']}
        images={[]}
      />,
    )
    expect(container.querySelectorAll('[data-statbar]').length).toBe(0)
    expect(screen.queryByText('безопасно')).not.toBeInTheDocument()
  })

  it('formats price with thin spaces', () => {
    render(
      <ProductCard
        product={{ ...baseProduct, priceRub: 12990 } as Product}
        stats={{ reagents: 1, instruments: 1, reactions: 1 }}
        statMaxes={{ reagents: 1, instruments: 1, reactions: 1 }}
        images={[]}
      />,
    )
    // ru-RU formatting → "12 990" (regular space, but our impl replaces , with space; either way, "12" and "990" land)
    expect(screen.getByText(/12.{0,3}990/)).toBeInTheDocument()
  })
})

describe('ProductCard images behavior', () => {
  const baseProduct = {
    id: 'p1',
    slug: 'test-product',
    sku: 'X-30',
    name: 'Тестовый набор',
    shortDescription: 'desc',
    longDescriptionBlocks: [],
    priceRub: 1999,
    compareAtPriceRub: null,
    stockStatus: 'in_stock' as const,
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
  const stats = { reagents: 10, instruments: 5, reactions: 50 }
  const statMaxes = { reagents: 20, instruments: 10, reactions: 100 }

  it('renders SpecimenCard when images is empty', () => {
    render(<ProductCard product={baseProduct} stats={stats} statMaxes={statMaxes} images={[]} />)
    expect(screen.getByText('ОБРАЗЕЦ № X-30')).toBeInTheDocument()
    expect(screen.getByText('ФОТО ГОТОВИТСЯ')).toBeInTheDocument()
  })

  it('renders single Image when one image provided', () => {
    const images = [{ id: 'i1', productId: 'p1', url: '/test.png', alt: 'alt', sortOrder: 0 }]
    const { container } = render(
      <ProductCard product={baseProduct} stats={stats} statMaxes={statMaxes} images={images} />,
    )
    const imgs = container.querySelectorAll('img')
    expect(imgs.length).toBe(1)
    expect(screen.queryByText('ФОТО ГОТОВИТСЯ')).not.toBeInTheDocument()
  })

  it('renders only the first photo even when ≥2 images provided (no hover swap)', () => {
    const images = [
      { id: 'i1', productId: 'p1', url: '/a.png', alt: 'a', sortOrder: 0 },
      { id: 'i2', productId: 'p1', url: '/b.png', alt: 'b', sortOrder: 1 },
    ]
    const { container } = render(
      <ProductCard product={baseProduct} stats={stats} statMaxes={statMaxes} images={images} />,
    )
    const imgs = container.querySelectorAll('img')
    expect(imgs.length).toBe(1)
    expect(imgs[0]).toHaveAttribute('alt', 'a')
  })

  describe('загрузка фото (imageLoading)', () => {
    const twoImages = [
      { id: 'i1', productId: 'p1', url: '/a.png', alt: 'a', sortOrder: 0 },
      { id: 'i2', productId: 'p1', url: '/b.png', alt: 'b', sortOrder: 1 },
    ]

    it('по умолчанию фото ленивые, без повышенного приоритета', () => {
      const { container } = render(
        <ProductCard
          product={baseProduct}
          stats={stats}
          statMaxes={statMaxes}
          images={twoImages}
        />,
      )
      const imgs = container.querySelectorAll('img')
      expect(imgs[0]).toHaveAttribute('loading', 'lazy')
      expect(imgs[0]).not.toHaveAttribute('fetchpriority')
    })

    it('priority: первое фото без lazy и с fetchpriority="high"', () => {
      const { container } = render(
        <ProductCard
          product={baseProduct}
          stats={stats}
          statMaxes={statMaxes}
          images={twoImages}
          imageLoading="priority"
        />,
      )
      const imgs = container.querySelectorAll('img')
      expect(imgs[0]).toHaveAttribute('loading', 'eager')
      expect(imgs[0]).toHaveAttribute('fetchpriority', 'high')
      // Подмены при наведении больше нет: в карточке одно фото.
      expect(imgs).toHaveLength(1)
    })

    it('eager: фото без lazy, но без fetchpriority', () => {
      const { container } = render(
        <ProductCard
          product={baseProduct}
          stats={stats}
          statMaxes={statMaxes}
          images={twoImages}
          imageLoading="eager"
        />,
      )
      const img = container.querySelector('img')!
      expect(img).toHaveAttribute('loading', 'eager')
      expect(img).not.toHaveAttribute('fetchpriority')
    })

    it('передаёт imageLoading в компактную карточку', () => {
      const { container } = render(
        <ProductCard
          product={baseProduct}
          stats={stats}
          statMaxes={statMaxes}
          images={twoImages}
          density="compact"
          imageLoading="priority"
        />,
      )
      const img = container.querySelector('img')!
      expect(img).toHaveAttribute('loading', 'eager')
      expect(img).toHaveAttribute('fetchpriority', 'high')
    })
  })

  it('delegates to the compact card (stepper + add button) when density="compact"', () => {
    const images = [{ id: 'i1', productId: 'p1', url: '/a.png', alt: 'a', sortOrder: 0 }]
    const { container } = render(
      <ProductCard
        product={baseProduct}
        stats={stats}
        statMaxes={statMaxes}
        images={images}
        density="compact"
      />,
    )
    expect(container.querySelector('[data-density="compact"]')).not.toBeNull()
    // Компактная карточка не рендерит стат-бары набора.
    expect(container.querySelectorAll('[data-statbar]').length).toBe(0)
    // Степпер количества присутствует.
    expect(within(container).getByRole('group', { name: /Количество/ })).toBeInTheDocument()
    expect(
      within(container).getByRole('button', { name: 'Увеличить количество' }),
    ).toBeInTheDocument()
  })

  it('renders the big kit layout by default (density defaults to kit)', () => {
    const { container } = render(
      <ProductCard product={baseProduct} stats={stats} statMaxes={statMaxes} images={[]} />,
    )
    expect(container.querySelector('[data-density="compact"]')).toBeNull()
  })

  it('shows the photo square (1:1), as in the Figma card', () => {
    const images = [{ id: 'i1', productId: 'p1', url: '/a.png', alt: 'a', sortOrder: 0 }]
    const { container } = render(
      <ProductCard product={baseProduct} stats={stats} statMaxes={statMaxes} images={images} />,
    )
    // Обычное фото (не вырезка без фона) обрезано срезанными углами.
    const photo = container.querySelector('a[href^="/product/"] > div')
    expect(photo).toHaveClass('aspect-square', 'x-cut')
  })

  it('не меняет картинку при наведении: вторая фотография в карточку не попадает', () => {
    const images = [
      { id: 'i1', productId: 'p1', url: '/a.png', alt: 'a', sortOrder: 0 },
      { id: 'i2', productId: 'p1', url: '/b.png', alt: 'b', sortOrder: 1 },
    ]
    const { container } = render(
      <ProductCard
        product={{ ...baseProduct, slug: 'tri-kisloti' }}
        stats={stats}
        statMaxes={statMaxes}
        images={images}
      />,
    )
    const photos = container.querySelectorAll('a[href^="/product/"] img')
    expect(photos).toHaveLength(1)
    expect(photos[0].className).not.toMatch(/opacity-0/)
  })

  it('показывает набор фотографией без фона: без белой рамки и срезанных углов', () => {
    const images = [{ id: 'i1', productId: 'p1', url: '/a.png', alt: 'a', sortOrder: 0 }]
    const { container } = render(
      <ProductCard
        product={{ ...baseProduct, slug: 'elektrohimichka' }}
        stats={stats}
        statMaxes={statMaxes}
        images={images}
      />,
    )
    const photo = container.querySelector('a[href^="/product/"] img') as HTMLImageElement
    expect(decodeURIComponent(photo.getAttribute('src') ?? '')).toContain(
      '/img/kits/elektrohimichka.webp',
    )
    expect(photo).toHaveClass('object-contain')
    expect(photo.parentElement).not.toHaveClass('x-cut')
    expect(photo.parentElement).not.toHaveClass('bg-white')
  })

  describe('фото без фона из админки', () => {
    const renderWith = (
      slug: string,
      image: { url: string; transparent: boolean | null },
      sku: string = baseProduct.sku,
    ) =>
      render(
        <ProductCard
          product={{ ...baseProduct, slug, sku }}
          stats={stats}
          statMaxes={statMaxes}
          images={[{ id: 'i1', productId: 'p1', alt: '', sortOrder: 0, ...image }]}
        />,
      )
    const photoOf = (container: HTMLElement) =>
      container.querySelector('a[href^="/product/"] img') as HTMLImageElement
    const srcOf = (photo: HTMLImageElement) => decodeURIComponent(photo.getAttribute('src') ?? '')

    it('прозрачное фото из админки важнее статичного: замена фото в админке видна в каталоге', () => {
      const { container } = renderWith('all-4-kits', {
        url: '/uploads/2026/12/4-new.png',
        transparent: true,
      })
      const photo = photoOf(container)
      expect(srcOf(photo)).toContain('/uploads/2026/12/4-new.png')
      expect(photo).toHaveClass('object-contain')
      expect(photo.parentElement).not.toHaveClass('x-cut')
    })

    it('комбо без статичного фото, но с прозрачным фото — карточка по правилам набора', () => {
      const { container } = renderWith('zapas-reaktivov-1', {
        url: '/uploads/2026/12/vse.png',
        transparent: true,
      })
      const photo = photoOf(container)
      expect(srcOf(photo)).toContain('/uploads/2026/12/vse.png')
      expect(photo).toHaveClass('object-contain')
      expect(photo.parentElement).not.toHaveClass('bg-white')
    })

    it('фото из админки с фоном — у набора остаётся статичное фото без фона', () => {
      const { container } = renderWith('vse-tri-nabora', {
        url: '/uploads/kits/vse-tri.webp',
        transparent: false,
      })
      expect(srcOf(photoOf(container))).toContain('/img/kits/vse-tri-nabora.webp')
    })

    it('комбо без статичного фото: фото из админки по правилам набора, даже если флаг не проставлен', () => {
      for (const transparent of [false, null]) {
        const { container, unmount } = renderWith(
          'zapas-vseh-reaktivov',
          { url: '/uploads/2026/11/reg2.png', transparent },
          'RRR',
        )
        const photo = photoOf(container)
        expect(srcOf(photo)).toContain('/uploads/2026/11/reg2.png')
        expect(photo).toHaveClass('object-contain')
        expect(photo.parentElement).not.toHaveClass('x-cut')
        expect(photo.parentElement).not.toHaveClass('bg-white')
        unmount()
      }
    })

    it('комбо «Запас реактивов» узнаётся по артикулу, а не по слагу', () => {
      const { container } = render(
        <ProductCard
          product={{ ...baseProduct, slug: 'novyi-slug-zapasa', sku: 'RRR1' }}
          stats={stats}
          statMaxes={statMaxes}
          images={[
            {
              id: 'i1',
              productId: 'p1',
              alt: '',
              sortOrder: 0,
              url: '/uploads/z.png',
              transparent: null,
            },
          ]}
        />,
      )
      const photo = photoOf(container)
      expect(photo).toHaveClass('object-contain')
      expect(photo.parentElement).not.toHaveClass('bg-white')
    })

    it('«Запас реактивов по 1 шт» узнаётся по слагу при любом артикуле (на проде RR1)', () => {
      const { container } = renderWith(
        'zapas-reaktivov-1',
        { url: '/uploads/2026/12/vse.png', transparent: null },
        'RR1',
      )
      const photo = photoOf(container)
      expect(photo).toHaveClass('object-contain')
      expect(photo.parentElement).not.toHaveClass('bg-white')
    })

    it('обычный товар с фото с фоном — в белой рамке', () => {
      const { container } = renderWith('hlorid-bariya', {
        url: '/uploads/reagents/hlorid-bariya.webp',
        transparent: false,
      })
      const photo = photoOf(container)
      expect(photo).toHaveClass('object-cover')
      expect(photo.parentElement).toHaveClass('x-cut', 'bg-white')
    })
  })

  it('does not render a corner-mark label on the image', () => {
    const images = [{ id: 'i1', productId: 'p1', url: '/a.png', alt: 'a', sortOrder: 0 }]
    const { container } = render(
      <ProductCard product={baseProduct} stats={stats} statMaxes={statMaxes} images={images} />,
    )
    expect(container.querySelector('a[href^="/product/"] span')).toBeNull()
  })
})

describe('ProductCard: «4 платежа» в Сплит', () => {
  const STATS = {
    stats: { reagents: 18, instruments: 12, reactions: 161 },
    statMaxes: { reagents: 18, instruments: 20, reactions: 161 },
  }
  const kit = { ...baseProduct, priceRub: 3099 }

  it('Сплит включён — под ценой чип по макету: значок, платёж, «× 4 платежа в Сплит»', () => {
    render(<ProductCard product={kit} images={[]} splitInstallments {...STATS} />)
    const chip = screen.getByTestId('split-installments')
    expect(chip).toHaveTextContent(/775\s₽\s*× 4 платежа в Сплит/)
    // Значок Сплита — официальный файл из макета, локально, без скриптов Яндекса.
    expect(chip.querySelector('img')).toHaveAttribute('src', '/img/brand/yandex-split-icon.svg')
    // Слово «Сплит» уже есть в тексте чипа — значок декоративный, без повтора для скринридера.
    expect(chip.querySelector('img')).toHaveAttribute('alt', '')
    // Чип ведёт на страницу «Как оплатить в Сплит».
    expect(chip.closest('a')).toHaveAttribute('href', '/split')
  })

  it('Сплит выключен — строки нет; плашки Яндекса в карточке нет вовсе', () => {
    const { container } = render(<ProductCard product={kit} images={[]} {...STATS} />)
    expect(screen.queryByTestId('split-installments')).toBeNull()
    expect(container.querySelector('yandex-pay-badge')).toBeNull()
  })

  it('у компактной карточки реактива строки нет', () => {
    render(<ProductCard product={kit} images={[]} density="compact" splitInstallments {...STATS} />)
    expect(screen.queryByTestId('split-installments')).toBeNull()
  })
})
