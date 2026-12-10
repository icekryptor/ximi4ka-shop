import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, renderHook, screen, waitFor, within } from '@testing-library/react'
import type {
  RouletteMe,
  RouletteReelCard,
  RouletteSpinView,
  RouletteTier,
} from '@ximi4ka-shop/shared/types/roulette'
import { ApiError } from '@/lib/api'
import { OPEN_CART_EVENT } from '@/lib/cart'
import { SUPPORT_URL } from '@/lib/contacts'
import { reelTargetX } from '@/lib/roulette'
import { resetRouletteMeCache, useRouletteMe } from '@/lib/useRouletteMe'
import { RouletteModal } from './RouletteModal'

const api = vi.hoisted(() => ({ getRouletteMe: vi.fn(), spinRoulette: vi.fn() }))
vi.mock('@/lib/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/api')>()),
  getRouletteMe: api.getRouletteMe,
  spinRoulette: api.spinRoulette,
}))
const account = vi.hoisted(() => ({ attachRoulette: vi.fn() }))
vi.mock('@/lib/accountApi', () => account)

const nav = vi.hoisted(() => ({ search: '' }))
vi.mock('next/navigation', () => ({
  usePathname: () => '/catalog',
  useSearchParams: () => new URLSearchParams(nav.search),
}))

// Предзагрузка картинок ленты: по умолчанию готово сразу, тест может её придержать.
const preload = vi.hoisted(() => ({ fn: vi.fn() }))
vi.mock('@/lib/reelPreload', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/reelPreload')>()),
  preloadReelImages: preload.fn,
}))

// Только useReducedMotion; LazyMotion остаётся настоящим для MotionRoot.
const motion = vi.hoisted(() => ({ reduce: false }))
vi.mock('framer-motion', async (importOriginal) => ({
  ...(await importOriginal<typeof import('framer-motion')>()),
  useReducedMotion: () => motion.reduce,
}))

const TIERS: RouletteTier[] = ['common', 'uncommon', 'rare', 'epic', 'legendary']
/** 9 декабря 2026, полдень по Москве. */
const EXPIRES = '2026-12-09T09:00:00.000Z'
/** «Сейчас» в тестах — до срока приза: иначе после 9 декабря приз считается сгоревшим. */
const NOW = new Date('2026-12-01T09:00:00.000Z')
const LEAD = 'Крутите — что выпадет, то подарим бесплатно к заказу от 3000 ₽'
const FAIL = 'Не получилось — попробуйте ещё раз'

function card(i: number, over: Partial<RouletteReelCard> = {}): RouletteReelCard {
  return { slug: `r-${i}`, name: `Реактив ${i}`, imageUrl: null, tier: TIERS[i % 5], ...over }
}

function spin(over: Partial<RouletteSpinView> = {}): RouletteSpinView {
  const reel = Array.from({ length: 50 }, (_, i) => card(i))
  reel[44] = card(44, { slug: 'tri-kisloti', name: 'Три кислоты', tier: 'rare' })
  return {
    reel,
    winIndex: 44,
    prize: reel[44],
    expiresAt: EXPIRES,
    claimed: false,
    attachedToAccount: false,
    available: true,
    ...over,
  }
}

const me = (s: RouletteSpinView | null): RouletteMe => ({ rouletteEnabled: true, spin: s })

/** Модалка берёт состояние из общего кеша useRouletteMe: дожидаемся ответа /me. */
async function renderModal(initial: RouletteSpinView | null = null, onClose = vi.fn()) {
  api.getRouletteMe.mockResolvedValue(me(initial))
  const utils = render(<RouletteModal onClose={onClose} />)
  await act(async () => {
    await Promise.resolve()
  })
  await waitFor(() => expect(api.getRouletteMe).toHaveBeenCalled())
  return { ...utils, onClose }
}

async function flushFake(ms = 0) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })
}

function signIn() {
  document.cookie = 'ximi4ka_customer_csrf=abc; path=/'
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: NOW })
  nav.search = ''
  motion.reduce = false
  preload.fn.mockReset().mockResolvedValue(undefined)
  resetRouletteMeCache()
  api.getRouletteMe.mockReset()
  api.spinRoulette.mockReset()
  account.attachRoulette.mockReset().mockResolvedValue(null)
  document.cookie = 'ximi4ka_customer_csrf=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/'
})

afterEach(() => {
  vi.useRealTimers()
})

describe('<RouletteModal>', () => {
  it('до спина: «Новогодняя рулетка», текст про 3000 ₽, «Крутить», «Правила акции» → /ruletka-pravila', async () => {
    await renderModal()

    const dialog = screen.getByRole('dialog', { name: 'Новогодняя рулетка' })
    expect(dialog).toHaveAttribute('aria-modal', 'true')
    expect(dialog.parentElement).toBe(document.body)
    expect(within(dialog).getByRole('heading', { name: 'Новогодняя рулетка' })).toBeInTheDocument()
    expect(within(dialog).getByText(LEAD)).toBeInTheDocument()
    const button = within(dialog).getByRole('button', { name: 'Крутить' })
    expect(button).toBeEnabled()
    expect(button).toHaveClass('x-btn', 'x-btn-counter')
    expect(within(dialog).getByRole('link', { name: 'Правила акции' })).toHaveAttribute(
      'href',
      '/ruletka-pravila',
    )
    expect(screen.queryByTestId('roulette-win')).not.toBeInTheDocument()
    expect(api.spinRoulette).not.toHaveBeenCalled()
  })

  it('окно на ночной секции: плазма без движения, стекло, радиус panel, слой modal', async () => {
    await renderModal()

    const dialog = screen.getByRole('dialog')
    expect(dialog.className).toContain('z-[var(--x-z-modal)]')
    const panel = screen.getByTestId('roulette-panel')
    expect(panel).toHaveClass('x-fluid', 'x-fluid-plasma', 'x-fluid-night', 'x-fluid-calm')
    expect(panel.className).toContain('bg-[var(--x-night)]')
    expect(panel.className).toContain('text-[var(--x-on-night)]')
    // слои фона шире окна: overflow: clip, а не hidden — иначе фокус на кнопке
    // прокручивал окно и шапка уезжала вверх (на 375 px — 81 px сдвига)
    expect(panel).toHaveClass('overflow-clip')
    expect(panel.className).toContain('rounded-t-[var(--x-radius-panel)]')
    expect(screen.getByText(LEAD).closest('.x-glass')).toHaveClass('x-glass-night')
  })

  it('закрытие: кнопка «Закрыть», Escape и подложка зовут onClose; прокрутка страницы заблокирована', async () => {
    document.body.style.overflow = 'auto'
    const { onClose, unmount } = await renderModal()
    expect(document.body.style.overflow).toBe('hidden')

    fireEvent.click(screen.getByRole('button', { name: 'Закрыть окно' }))
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })
    fireEvent.click(screen.getByTestId('roulette-backdrop'))
    expect(onClose).toHaveBeenCalledTimes(3)

    unmount()
    expect(document.body.style.overflow).toBe('auto')
  })

  it('Tab ходит по кругу внутри окна', async () => {
    await renderModal()

    const dialog = screen.getByRole('dialog')
    const spinButton = within(dialog).getByRole('button', { name: 'Крутить' })
    const close = within(dialog).getByRole('button', { name: 'Закрыть окно' })
    // фокус при открытии — на самом окне, чтобы случайный Enter не крутил рулетку
    expect(screen.getByTestId('roulette-panel')).toHaveFocus()

    close.focus()
    fireEvent.keyDown(close, { key: 'Tab' })
    expect(spinButton).toHaveFocus()
    fireEvent.keyDown(spinButton, { key: 'Tab', shiftKey: true })
    expect(close).toHaveFocus()
  })

  it('клик: один запрос спина, кнопка заблокирована, приз — только после остановки ленты', async () => {
    await renderModal()
    vi.useRealTimers()
    vi.useFakeTimers({ now: NOW })
    api.spinRoulette.mockResolvedValue(spin())

    const button = screen.getByRole('button', { name: 'Крутить' })
    fireEvent.click(button)
    fireEvent.click(button)
    await flushFake()

    expect(api.spinRoulette).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('button', { name: 'Крутить' })).toBeDisabled()
    // лента уже из ответа, но карточки выигрыша ещё нет
    expect(within(screen.getByTestId('roulette-reel')).getByText('Три кислоты')).toBeInTheDocument()

    await flushFake(5_900)
    expect(screen.queryByTestId('roulette-win')).not.toBeInTheDocument()
    expect(screen.getByTestId('roulette-live')).toBeEmptyDOMElement()

    await flushFake(600)
    const win = screen.getByTestId('roulette-win')
    expect(win).toHaveTextContent('Три кислоты')
    expect(win).toHaveTextContent('редкий')
    expect(screen.queryByRole('button', { name: 'Крутить' })).not.toBeInTheDocument()
    expect(api.spinRoulette).toHaveBeenCalledTimes(1)
  })

  it('новогодний декор: гирлянда и снежинки скрыты от чтения и не мешают кликам', async () => {
    await renderModal()
    const garland = screen.getByTestId('roulette-garland')
    const snow = screen.getByTestId('roulette-snow')
    for (const el of [garland, snow]) {
      expect(el).toHaveAttribute('aria-hidden', 'true')
      expect(el.className).toContain('pointer-events-none')
    }
    expect(garland.querySelectorAll('.roulette-bulb')).toHaveLength(12)
    // закрыть — после гирлянды в разметке: крестик рисуется поверх лампочек
    const panel = screen.getByTestId('roulette-panel')
    const close = screen.getByRole('button', { name: 'Закрыть окно' })
    expect(garland.compareDocumentPosition(close) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(panel.firstElementChild).toBe(snow)
  })

  it('лента едет только после предзагрузки картинок; до этого «Крутить» занята', async () => {
    await renderModal()
    let release: () => void = () => {}
    preload.fn.mockReturnValue(new Promise<void>((r) => (release = r)))
    api.spinRoulette.mockResolvedValue(spin())

    fireEvent.click(screen.getByRole('button', { name: 'Крутить' }))
    await waitFor(() => expect(preload.fn).toHaveBeenCalledTimes(1))
    expect(preload.fn.mock.calls[0][0]).toHaveLength(50)
    // картинки ещё грузятся: в ленте заглушки, кнопка занята
    expect(within(screen.getByTestId('roulette-reel')).queryByText('Три кислоты')).toBeNull()
    expect(screen.getByRole('button', { name: 'Крутить' })).toBeDisabled()

    await act(async () => release())
    expect(within(screen.getByTestId('roulette-reel')).getByText('Три кислоты')).toBeInTheDocument()
  })

  it('без движения (reduced motion) приз сразу, картинки не ждём', async () => {
    motion.reduce = true
    await renderModal()
    api.spinRoulette.mockResolvedValue(spin())

    fireEvent.click(screen.getByRole('button', { name: 'Крутить' }))
    await waitFor(() => expect(screen.getByTestId('roulette-win')).toBeInTheDocument())
    expect(preload.fn).not.toHaveBeenCalled()
  })

  it('результат объявляется в aria-live', async () => {
    motion.reduce = true
    await renderModal()
    api.spinRoulette.mockResolvedValue(spin())

    const live = screen.getByTestId('roulette-live')
    expect(live).toHaveAttribute('aria-live', 'polite')
    fireEvent.click(screen.getByRole('button', { name: 'Крутить' }))

    await waitFor(() => expect(live).toHaveTextContent('Выпало: Три кислоты · редкий.'))
    expect(live).toHaveTextContent('до 9 декабря')
  })

  it('prefers-reduced-motion: приз сразу после ответа', async () => {
    motion.reduce = true
    await renderModal()
    vi.useRealTimers()
    vi.useFakeTimers({ now: NOW })
    api.spinRoulette.mockResolvedValue(spin())

    fireEvent.click(screen.getByRole('button', { name: 'Крутить' }))
    await flushFake()

    expect(screen.getByTestId('roulette-win')).toHaveTextContent('Три кислоты')
    expect(screen.queryByRole('button', { name: 'Крутить' })).not.toBeInTheDocument()
    vi.useRealTimers()
    // лента без прокрутки стоит на выигрыше: jsdom → запасные 324 px, 3 карточки в кадре
    const track = screen.getByTestId('roulette-reel').querySelector<HTMLElement>('div.flex.w-max')
    const x = reelTargetX(44, (324 - 2 * 8) / 3, 8, 324)
    await waitFor(() => expect(track?.style.transform).toBe(`translateX(${x}px)`))
  })

  it('спин уже был — сразу выигрыш, без кнопки и запроса', async () => {
    await renderModal(spin())

    expect(await screen.findByTestId('roulette-win')).toHaveTextContent('Три кислоты')
    expect(screen.queryByRole('button', { name: 'Крутить' })).not.toBeInTheDocument()
    expect(screen.queryByText(LEAD)).not.toBeInTheDocument()
    expect(api.spinRoulette).not.toHaveBeenCalled()
  })

  it('не вошёл: «Выпало: … · редкий», дата «до 9 декабря», «Войти и забрать» → /account/login?next=%2Fcatalog', async () => {
    await renderModal(spin())

    const win = await screen.findByTestId('roulette-win')
    expect(win).toHaveTextContent(
      'Приз ваш, если до 9 декабря оформите заказ от 3000 ₽. Войдите или зарегистрируйтесь, чтобы закрепить приз',
    )
    expect(screen.getByTestId('roulette-live')).toHaveTextContent(
      'Выпало: Три кислоты · редкий. Приз ваш, если до 9 декабря оформите заказ от 3000 ₽.',
    )
    expect(screen.getByRole('link', { name: 'Войти и забрать' })).toHaveAttribute(
      'href',
      '/account/login?next=%2Fcatalog',
    )
  })

  it('вошёл: «Приз закреплён за вами до 9 декабря», «В корзину» открывает корзину и закрывает окно', async () => {
    signIn()
    const { onClose } = await renderModal(spin({ attachedToAccount: true }))
    const opened = vi.fn()
    window.addEventListener(OPEN_CART_EVENT, opened)

    const win = await screen.findByTestId('roulette-win')
    expect(win).toHaveTextContent(
      'Приз закреплён за вами до 9 декабря. Оформите заказ от 3000 ₽ — и он поедет с посылкой',
    )
    expect(screen.queryByRole('link', { name: 'Войти и забрать' })).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Продолжить покупки' }))
    expect(onClose).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByRole('button', { name: 'В корзину' }))
    expect(onClose).toHaveBeenCalledTimes(2)
    expect(opened).toHaveBeenCalledTimes(1)
    window.removeEventListener(OPEN_CART_EVENT, opened)
  })

  it('вошёл, выпал месяц платформы: не про посылку, а про доступ после оплаты', async () => {
    signIn()
    const learn = card(44, {
      slug: 'learn-platform-month',
      name: 'Месяц полного доступа к обучающей платформе',
      tier: 'rare',
    })
    const s = spin({ attachedToAccount: true })
    s.reel[44] = learn
    s.prize = learn
    await renderModal(s)

    const win = await screen.findByTestId('roulette-win')
    expect(win).toHaveTextContent(
      'Приз закреплён за вами до 9 декабря. Оформите заказ от 3000 ₽ — после оплаты менеджер откроет вам доступ к платформе',
    )
    expect(win).not.toHaveTextContent(/посылк/)
  })

  it('месяц платформы недоступен — «Приз сейчас недоступен», без слов про склад', async () => {
    const learn = card(44, { slug: 'learn-platform-month', name: 'Месяц платформы', tier: 'rare' })
    const s = spin({ available: false, attachedToAccount: true })
    s.reel[44] = learn
    s.prize = learn
    await renderModal(s)

    const win = await screen.findByTestId('roulette-win')
    expect(win).toHaveTextContent('Приз сейчас недоступен — напишите нам')
    expect(win).not.toHaveTextContent(/склад/)
  })

  it('CSRF-cookie есть, но спин не на аккаунте — всё равно «Войти и забрать» (R9)', async () => {
    signIn()
    await renderModal(spin({ attachedToAccount: false }))

    expect(await screen.findByTestId('roulette-win')).toHaveTextContent(
      'Приз ваш, если до 9 декабря оформите заказ от 3000 ₽. Войдите или зарегистрируйтесь, чтобы закрепить приз',
    )
    expect(screen.getByRole('link', { name: 'Войти и забрать' })).toBeInTheDocument()
    expect(screen.queryByText(/закреплён/)).not.toBeInTheDocument()
  })

  it('«Войти и забрать» возвращает на ту же страницу с параметрами', async () => {
    nav.search = 'page=2&sort=price'
    await renderModal(spin())

    expect(await screen.findByRole('link', { name: 'Войти и забрать' })).toHaveAttribute(
      'href',
      `/account/login?next=${encodeURIComponent('/catalog?page=2&sort=price')}`,
    )
  })

  it('после спина фокус остаётся в окне: Escape с активного элемента закрывает окно', async () => {
    const { onClose } = await renderModal()
    vi.useRealTimers()
    vi.useFakeTimers({ now: NOW })
    api.spinRoulette.mockResolvedValue(spin())

    const button = screen.getByRole('button', { name: 'Крутить' })
    button.focus()
    fireEvent.click(button)
    await flushFake()
    // кнопка заблокирована на время прокрутки — фокус уже на окне
    expect(screen.getByRole('dialog')).toContainElement(document.activeElement as HTMLElement)
    expect(document.activeElement).not.toBe(button)

    await flushFake(6_500)
    expect(screen.getByTestId('roulette-win')).toBeInTheDocument()
    expect(document.activeElement).not.toBe(document.body)
    expect(screen.getByRole('dialog')).toContainElement(document.activeElement as HTMLElement)

    fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('приз уже в заказе — «Приз уже в вашем заказе», без входа и корзины', async () => {
    await renderModal(spin({ claimed: true, attachedToAccount: true }))

    expect(await screen.findByTestId('roulette-win')).toHaveTextContent('Приз уже в вашем заказе')
    expect(screen.queryByRole('button', { name: 'В корзину' })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Войти и забрать' })).not.toBeInTheDocument()
  })

  it('кеш со спином «закреплён», а приз уже забран заказом — окно перечитывает /me и не показывает старое', async () => {
    // Значок или корзина успели положить в кеш спин до оформления заказа.
    api.getRouletteMe.mockResolvedValueOnce(me(spin({ attachedToAccount: true })))
    const warm = renderHook(() => useRouletteMe())
    await waitFor(() => expect(warm.result.current.me?.spin?.attachedToAccount).toBe(true))

    api.getRouletteMe.mockResolvedValue(me(spin({ attachedToAccount: true, claimed: true })))
    render(<RouletteModal onClose={vi.fn()} />)

    await waitFor(() =>
      expect(screen.getByTestId('roulette-win')).toHaveTextContent('Приз уже в вашем заказе'),
    )
    expect(screen.getByTestId('roulette-win')).not.toHaveTextContent('Приз закреплён')
    expect(api.getRouletteMe).toHaveBeenCalledTimes(2)
  })

  it('приз истёк — «Приз истёк», без кнопок действия', async () => {
    await renderModal(spin({ expiresAt: '2026-11-01T09:00:00.000Z' }))

    expect(await screen.findByTestId('roulette-win')).toHaveTextContent(
      'Приз истёк: забрать его можно было до 1 ноября',
    )
    expect(screen.queryByRole('link', { name: 'Войти и забрать' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'В корзину' })).not.toBeInTheDocument()
  })

  it('товар приза кончился — «Приз закончился на складе — напишите нам» со ссылкой на поддержку', async () => {
    await renderModal(spin({ available: false, attachedToAccount: true }))

    expect(await screen.findByTestId('roulette-win')).toHaveTextContent(
      'Приз закончился на складе — напишите нам',
    )
    expect(screen.getByRole('link', { name: 'Написать нам' })).toHaveAttribute('href', SUPPORT_URL)
    expect(screen.queryByRole('button', { name: 'В корзину' })).not.toBeInTheDocument()
  })

  it('429 — текст сервера; сетевая ошибка — «Не получилось…», повтор работает', async () => {
    motion.reduce = true
    await renderModal()
    api.spinRoulette
      .mockRejectedValueOnce(
        new ApiError(
          429,
          'roulette_ip_limit',
          'С этого адреса сегодня уже крутили — загляните завтра',
        ),
      )
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce(spin())

    fireEvent.click(screen.getByRole('button', { name: 'Крутить' }))
    expect(
      await screen.findByText('С этого адреса сегодня уже крутили — загляните завтра'),
    ).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Крутить' })).toBeEnabled()

    fireEvent.click(screen.getByRole('button', { name: 'Крутить' }))
    expect(await screen.findByText(FAIL)).toBeInTheDocument()
    expect(
      screen.queryByText('С этого адреса сегодня уже крутили — загляните завтра'),
    ).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Крутить' }))
    expect(await screen.findByTestId('roulette-win')).toHaveTextContent('Три кислоты')
    expect(screen.queryByText(FAIL)).not.toBeInTheDocument()
    expect(api.spinRoulette).toHaveBeenCalledTimes(3)
  })

  it('тело ошибки не JSON (code unknown) — наш текст, не технический', async () => {
    await renderModal()
    api.spinRoulette.mockRejectedValueOnce(
      new ApiError(503, 'unknown', 'Request failed with status 503'),
    )

    fireEvent.click(screen.getByRole('button', { name: 'Крутить' }))
    expect(await screen.findByText(FAIL)).toBeInTheDocument()
    expect(screen.queryByText(/Request failed/)).not.toBeInTheDocument()
  })

  it('409 roulette_browser_used — подтягиваем спин браузера: выигрыш вместо кнопки', async () => {
    await renderModal()
    api.spinRoulette.mockRejectedValueOnce(
      new ApiError(409, 'roulette_browser_used', 'В этом браузере рулетку уже крутили'),
    )
    api.getRouletteMe.mockResolvedValue(me(spin()))

    fireEvent.click(screen.getByRole('button', { name: 'Крутить' }))
    expect(await screen.findByTestId('roulette-win')).toHaveTextContent('Три кислоты')
    expect(api.getRouletteMe).toHaveBeenCalledTimes(2)
    expect(screen.queryByRole('button', { name: 'Крутить' })).not.toBeInTheDocument()
  })

  it.each([
    [409, 'roulette_browser_used', 'В этом браузере рулетку уже крутили'],
    [503, 'roulette_unavailable', 'Призы закончились — загляните позже'],
  ])('%i — текст сервера', async (status, code, message) => {
    await renderModal()
    api.spinRoulette.mockRejectedValueOnce(new ApiError(status, code, message))

    fireEvent.click(screen.getByRole('button', { name: 'Крутить' }))
    expect(await screen.findByText(message)).toBeInTheDocument()
  })

  it('окно закрыли во время прокрутки — спин всё равно попадает в общий кеш', async () => {
    const { unmount } = await renderModal()
    vi.useRealTimers()
    vi.useFakeTimers({ now: NOW })
    api.spinRoulette.mockResolvedValue(spin())
    fireEvent.click(screen.getByRole('button', { name: 'Крутить' }))
    await flushFake()
    expect(screen.queryByTestId('roulette-win')).not.toBeInTheDocument()

    // закрыли до остановки ленты и открыли снова — сразу выигрыш, без нового запроса.
    // Окно при открытии перечитывает /me: сервер к этому моменту уже знает спин.
    unmount()
    vi.useRealTimers()
    api.getRouletteMe.mockResolvedValue(me(spin()))
    render(<RouletteModal onClose={vi.fn()} />)

    expect(await screen.findByTestId('roulette-win')).toHaveTextContent('Три кислоты')
    expect(screen.queryByRole('button', { name: 'Крутить' })).not.toBeInTheDocument()
    expect(api.spinRoulette).toHaveBeenCalledTimes(1)
  })

  it('в разметке окна нет lj-, hex, rounded-[число], z-[число]', async () => {
    await renderModal(spin({ attachedToAccount: true }))
    await screen.findByTestId('roulette-win')

    const html = screen.getByRole('dialog').outerHTML
    expect(html).not.toMatch(/lj-/)
    expect(html).not.toMatch(/#[0-9a-f]{3,8}\b/i)
    expect(html).not.toMatch(/rounded-\[\d/)
    expect(html).not.toMatch(/z-\[\d/)
  })
})
