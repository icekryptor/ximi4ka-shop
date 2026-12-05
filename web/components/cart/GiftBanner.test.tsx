import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { Product } from '@ximi4ka-shop/shared'
import { GiftBanner, giftShortName } from './GiftBanner'
import { loadGiftChoice, saveGiftChoice } from '@/lib/gift'

const getPublishedProduct = vi.hoisted(() => vi.fn())
vi.mock('@/lib/api', () => ({ getPublishedProduct }))

// В jsdom нет canvas: цвет угла картинки подставляем, остальное — настоящее.
const sampleEdgeColors = vi.hoisted(() => vi.fn())
vi.mock('@/lib/imageTileColor', async (importActual) => ({
  ...(await importActual<typeof import('@/lib/imageTileColor')>()),
  sampleEdgeColors,
}))

function product(slug: string, name: string, overrides: Partial<Product> = {}): Product {
  return {
    id: `id-${slug}`,
    slug,
    name,
    stockStatus: 'in_stock',
    isPublished: true,
    priceRub: 199,
    images: [],
    ...overrides,
  } as Product
}

const CATALOG: Record<string, Product> = {
  'azotnaya-kislota-10': product('azotnaya-kislota-10', 'Азотная кислота'),
  'gidroksid-natriya': product('gidroksid-natriya', 'Гидроксид натрия'),
  'iodat-kaliya': product('iodat-kaliya', 'Йодат калия'),
  'sernaya-kislota': product('sernaya-kislota', 'Серная кислота'),
}

beforeEach(() => {
  window.localStorage.clear()
  getPublishedProduct.mockReset()
  getPublishedProduct.mockImplementation(async (slug: string) => {
    const found = CATALOG[slug]
    if (!found) throw new Error('not found')
    return found
  })
})

afterEach(() => {
  cleanup()
})

describe('GiftBanner', () => {
  it('в пустой корзине не показывается', () => {
    const { container } = render(<GiftBanner totalRub={0} />)
    expect(container).toBeEmptyDOMElement()
  })

  it('ниже порога подсказывает, сколько добавить, и не грузит реактивы', () => {
    render(<GiftBanner totalRub={2400} />)

    expect(screen.getByTestId('gift-banner')).toHaveTextContent(/подарок/i)
    expect(screen.getByTestId('gift-banner')).toHaveTextContent(/600\s*₽/)
    expect(screen.queryByRole('radio')).not.toBeInTheDocument()
    expect(getPublishedProduct).not.toHaveBeenCalled()
  })

  it('от порога: «Вам подарок!» и четыре реактива на выбор', async () => {
    render(<GiftBanner totalRub={3000} />)

    expect(screen.getByText('Вам подарок!')).toBeInTheDocument()
    expect(await screen.findByRole('radio', { name: /Азотная кислота/ })).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: /Гидроксид натрия/ })).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: /Йодат калия/ })).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: /Серная кислота/ })).toBeInTheDocument()
    expect(screen.getAllByRole('radio')).toHaveLength(4)
  })

  it('мини-карточка: фото реактива, выбранный подписан в заголовке плашки', async () => {
    CATALOG['iodat-kaliya'] = product('iodat-kaliya', 'Йодат калия', {
      images: [
        {
          id: 'i1',
          productId: 'id-iodat-kaliya',
          url: '/iodat.png',
          alt: 'Йодат калия, склянка',
          sortOrder: 0,
        },
      ],
    })
    try {
      render(<GiftBanner totalRub={3000} />)

      expect(await screen.findByAltText('Йодат калия, склянка')).toBeInTheDocument()
      expect(screen.getByTestId('gift-hint')).toHaveTextContent('Выберите реактив')

      fireEvent.click(screen.getByRole('radio', { name: /Йодат калия/ }))
      expect(screen.getByTestId('gift-hint')).toHaveTextContent('Йодат калия — бесплатно в заказе')
      const tile = screen.getByRole('radio', { name: /Йодат калия/ }).closest('label')
      expect(tile).toHaveAttribute('data-checked', 'true')
    } finally {
      CATALOG['iodat-kaliya'] = product('iodat-kaliya', 'Йодат калия')
    }
  })

  it('четыре плитки в ряд, фото во всю ширину плитки, без кнопок, роли скругления', async () => {
    render(<GiftBanner totalRub={3000} />)
    const group = await screen.findByRole('radiogroup', { name: 'Подарок на выбор' })
    expect(screen.queryByText('Выбрать')).not.toBeInTheDocument()
    expect(group.className).toContain('grid-cols-4')
    const banner = screen.getByTestId('gift-banner')
    // На широкой странице корзины не растягивается на всю ширину.
    expect(banner.className).toContain('max-w-[34rem]')
    expect(banner.className).toContain('rounded-[var(--x-radius-card)]')
    const tile = screen.getByRole('radio', { name: /Йодат калия/ }).closest('label')
    expect(tile?.className).toContain('rounded-[var(--x-radius-field)]')
  })

  it('в мини-карточке имя без фасовки, полное — в подсказке и после выбора', async () => {
    CATALOG['gidroksid-natriya'] = product('gidroksid-natriya', 'Гидроксид натрия 10%, 65 мл')
    try {
      render(<GiftBanner totalRub={3000} />)
      const radio = await screen.findByRole('radio', { name: /Гидроксид натрия/ })
      const tile = radio.closest('label')
      expect(tile).toHaveAttribute('title', 'Гидроксид натрия 10%, 65 мл')
      expect(tile).toHaveTextContent(/^Гидроксид натрия$/)

      fireEvent.click(radio)
      expect(screen.getByTestId('gift-hint')).toHaveTextContent('Гидроксид натрия 10%, 65 мл')
    } finally {
      CATALOG['gidroksid-natriya'] = product('gidroksid-natriya', 'Гидроксид натрия')
    }
  })

  it('плашка белая, плитка после загрузки фото — в цвет его фона', async () => {
    CATALOG['iodat-kaliya'] = product('iodat-kaliya', 'Йодат калия', {
      images: [
        { id: 'i1', productId: 'id-iodat-kaliya', url: '/iodat.png', alt: 'Йодат', sortOrder: 0 },
      ],
    })
    sampleEdgeColors.mockReturnValue({ left: [120, 40, 110], right: [130, 50, 120] })
    try {
      render(<GiftBanner totalRub={3000} />)
      expect(screen.getByTestId('gift-banner').className).toContain('bg-[var(--x-white)]')

      const img = await screen.findByAltText('Йодат')
      const tile = img.closest('label')!
      // До загрузки — нейтральная подложка.
      expect(tile.className).toContain('bg-[var(--x-paper-2)]')

      // jsdom не грузит картинки: делаем вид, что она загрузилась.
      Object.defineProperty(img, 'naturalWidth', { value: 128 })
      Object.defineProperty(img, 'complete', { value: true })
      fireEvent.load(img)
      await waitFor(() =>
        expect(tile.style.background).toBe(
          'linear-gradient(90deg, rgb(120, 40, 110), rgb(130, 50, 120))',
        ),
      )
      // Сиреневый фон тёмный — подпись белая.
      expect(tile.className).toContain('text-[var(--x-white)]')
    } finally {
      CATALOG['iodat-kaliya'] = product('iodat-kaliya', 'Йодат калия')
      sampleEdgeColors.mockReset()
    }
  })

  it('ленивая картинка, догрузившаяся позже, всё равно красит плитку', async () => {
    CATALOG['iodat-kaliya'] = product('iodat-kaliya', 'Йодат калия', {
      images: [
        { id: 'i1', productId: 'id-iodat-kaliya', url: '/iodat.png', alt: 'Йодат', sortOrder: 0 },
      ],
    })
    sampleEdgeColors.mockReturnValue({ left: [250, 157, 82], right: [243, 131, 31] })
    try {
      render(<GiftBanner totalRub={3000} />)
      const img = await screen.findByAltText('Йодат')
      const tile = img.closest('label')!

      // next/image уже позвал onLoad, а картинка ещё пустая.
      fireEvent.load(img)
      await new Promise((r) => setTimeout(r, 20))
      expect(tile.style.background).toBe('')

      Object.defineProperty(img, 'naturalWidth', { value: 128 })
      Object.defineProperty(img, 'complete', { value: true })
      fireEvent.load(img)
      await waitFor(() => expect(tile.style.background).toContain('rgb(250, 157, 82)'))
      // Оранжевый светлый — подпись чернилами.
      expect(tile.className).not.toContain('text-[var(--x-white)]')
    } finally {
      CATALOG['iodat-kaliya'] = product('iodat-kaliya', 'Йодат калия')
      sampleEdgeColors.mockReset()
    }
  })

  it('выбор сохраняется и переключается', async () => {
    render(<GiftBanner totalRub={3500} />)

    fireEvent.click(await screen.findByRole('radio', { name: /Йодат калия/ }))
    expect(loadGiftChoice()).toEqual({
      productId: 'id-iodat-kaliya',
      slug: 'iodat-kaliya',
      name: 'Йодат калия',
    })
    expect(screen.getByRole('radio', { name: /Йодат калия/ })).toBeChecked()

    fireEvent.click(screen.getByRole('radio', { name: /Гидроксид натрия/ }))
    expect(loadGiftChoice()?.slug).toBe('gidroksid-natriya')
    expect(screen.getByRole('radio', { name: /Йодат калия/ })).not.toBeChecked()
  })

  it('не предлагает закончившийся и неопубликованный реактив', async () => {
    CATALOG['gidroksid-natriya'] = product('gidroksid-natriya', 'Гидроксид натрия', {
      stockStatus: 'out_of_stock',
    })
    CATALOG['iodat-kaliya'] = product('iodat-kaliya', 'Йодат калия', { isPublished: false })
    try {
      render(<GiftBanner totalRub={3000} />)

      expect(await screen.findByRole('radio', { name: /Азотная кислота/ })).toBeInTheDocument()
      expect(screen.getAllByRole('radio')).toHaveLength(2)
    } finally {
      CATALOG['gidroksid-natriya'] = product('gidroksid-natriya', 'Гидроксид натрия')
      CATALOG['iodat-kaliya'] = product('iodat-kaliya', 'Йодат калия')
    }
  })

  it('сбой загрузки одного реактива не прячет остальные', async () => {
    getPublishedProduct.mockImplementation(async (slug: string) => {
      if (slug === 'gidroksid-natriya') throw new Error('network')
      return CATALOG[slug]
    })

    render(<GiftBanner totalRub={3000} />)

    expect(await screen.findByRole('radio', { name: /Азотная кислота/ })).toBeInTheDocument()
    expect(screen.getAllByRole('radio')).toHaveLength(3)
  })

  it('снимает сохранённый выбор, если реактива больше нет среди доступных', async () => {
    saveGiftChoice({ productId: 'id-gone', slug: 'gone', name: 'Исчезнувший' })

    render(<GiftBanner totalRub={3000} />)

    await screen.findByRole('radio', { name: /Азотная кислота/ })
    await waitFor(() => expect(loadGiftChoice()).toBeNull())
  })

  it('оставляет сохранённый выбор, пока он есть среди доступных', async () => {
    const saved = {
      productId: 'id-gidroksid-natriya',
      slug: 'gidroksid-natriya',
      name: 'Гидроксид натрия',
    }
    saveGiftChoice(saved)

    render(<GiftBanner totalRub={3000} />)

    expect(await screen.findByRole('radio', { name: /Гидроксид натрия/ })).toBeChecked()
    expect(loadGiftChoice()).toEqual(saved)
  })

  it('две плашки на экране (страница и drawer) не сбивают друг другу выбор', async () => {
    saveGiftChoice({ productId: 'id-iodat-kaliya', slug: 'iodat-kaliya', name: 'Йодат калия' })

    render(
      <>
        <GiftBanner totalRub={3000} />
        <GiftBanner totalRub={3000} />
      </>,
    )

    await waitFor(() =>
      expect(screen.getAllByRole('radio', { name: /Йодат калия/ })).toHaveLength(2),
    )
    for (const radio of screen.getAllByRole('radio', { name: /Йодат калия/ })) {
      expect(radio).toBeChecked()
    }
  })

  it('снимает выбор, когда сумма упала ниже порога', async () => {
    saveGiftChoice({ productId: 'id-iodat-kaliya', slug: 'iodat-kaliya', name: 'Йодат калия' })

    const { rerender } = render(<GiftBanner totalRub={3000} />)
    await screen.findByRole('radio', { name: /Йодат калия/ })

    act(() => rerender(<GiftBanner totalRub={2500} />))

    await waitFor(() => expect(loadGiftChoice()).toBeNull())
    expect(screen.queryByRole('radio')).not.toBeInTheDocument()
  })
})

describe('giftShortName', () => {
  it('отрезает фасовку и концентрацию', () => {
    expect(giftShortName('Гидроксид натрия 10%, 65 мл')).toBe('Гидроксид натрия')
    expect(giftShortName('Йодат калия 4 г')).toBe('Йодат калия')
    expect(giftShortName('Азотная кислота')).toBe('Азотная кислота')
  })
})
