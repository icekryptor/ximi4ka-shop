import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import { SettingsForm } from './SettingsForm'
import type { SiteSettings } from '@/lib/adminApi'

// Mock the admin API so the form tests don't reach out over the network.
// Using a spy-style mock rather than vi.mock with a factory keeps this file's
// imports stable and lets us reset call state between tests.
vi.mock('@/lib/adminApi', async (importOriginal) => {
  const mod = await importOriginal<typeof import('@/lib/adminApi')>()
  return {
    ...mod,
    adminUpdateSettings:
      vi.fn<(patch: Parameters<typeof mod.adminUpdateSettings>[0]) => Promise<SiteSettings>>(),
  }
})

import { adminUpdateSettings, ApiError } from '@/lib/adminApi'

const baseSettings: SiteSettings = {
  id: 'default',
  metrikaId: null,
  ga4Id: null,
  robotsTxt: 'User-agent: *\nAllow: /',
  llmsTxt: '',
  yandexWebmasterVerification: null,
  googleSiteVerification: null,
  ymlShopName: null,
  ymlCompany: null,
  ymlUrl: null,
  ymlCurrency: 'RUB',
  ymlDeliveryNote: null,
  yandexPayEnabled: false,
  yandexPayMode: 'sandbox',
  cloudpaymentsEnabled: false,
  cloudpaymentsMode: 'test',
  cloudpaymentsSurchargePercent: 0,
  coinsEnabled: false,
  coinsCashbackPercent: 10,
  rouletteEnabled: false,
  reviewBonusEnabled: false,
  reviewBonusYandexUrl: '',
  headerPromoText: null,
  trustStripItems: [],
  testimonials: [],
  updatedAt: '2026-04-20T00:00:00Z',
}

describe('SettingsForm', () => {
  beforeEach(() => {
    vi.mocked(adminUpdateSettings).mockReset()
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('renders all four sections with initial values', () => {
    render(
      <SettingsForm
        initial={{
          ...baseSettings,
          metrikaId: '123',
          ga4Id: 'G-XYZ',
          ymlUrl: 'https://ximi4ka.example',
        }}
      />,
    )
    expect(screen.getByLabelText(/Яндекс\.Метрика/)).toHaveValue('123')
    expect(screen.getByLabelText(/Google Analytics 4/)).toHaveValue('G-XYZ')
    expect(screen.getByLabelText(/^robots\.txt$/)).toHaveValue('User-agent: *\nAllow: /')
    expect(screen.getByLabelText(/URL магазина/)).toHaveValue('https://ximi4ka.example')
    // Toggle state from initial
    expect(screen.getByLabelText(/Включить Яндекс\.Pay/)).not.toBeChecked()
  })

  it('submits a PATCH with blank fields converted to null', async () => {
    vi.mocked(adminUpdateSettings).mockResolvedValueOnce({
      ...baseSettings,
      metrikaId: '99999',
    })
    render(<SettingsForm initial={baseSettings} />)

    fireEvent.change(screen.getByLabelText(/Яндекс\.Метрика/), {
      target: { value: '99999' },
    })
    fireEvent.click(screen.getByRole('button', { name: /Сохранить/ }))

    await waitFor(() => {
      expect(adminUpdateSettings).toHaveBeenCalledTimes(1)
    })
    const arg = vi.mocked(adminUpdateSettings).mock.calls[0][0]
    expect(arg.metrikaId).toBe('99999')
    // Unset string fields round-trip as null (not empty string).
    expect(arg.ga4Id).toBeNull()
    expect(arg.ymlUrl).toBeNull()
    // Boolean + enum pass through untouched.
    expect(arg.yandexPayEnabled).toBe(false)
    expect(arg.yandexPayMode).toBe('sandbox')
  })

  it('shows "Сохранено ✓" after a successful save', async () => {
    vi.mocked(adminUpdateSettings).mockResolvedValueOnce(baseSettings)
    render(<SettingsForm initial={baseSettings} />)
    fireEvent.click(screen.getByRole('button', { name: /Сохранить/ }))
    await waitFor(() => {
      expect(screen.getByTestId('saved-indicator')).toHaveTextContent(/Сохранено/)
    })
  })

  it('rejects an invalid YML URL client-side without calling the API', async () => {
    render(<SettingsForm initial={baseSettings} />)
    const urlInput = screen.getByLabelText(/URL магазина/) as HTMLInputElement
    // Swap to `type="text"` so the browser-native `url` constraint doesn't
    // block submission before our handler runs.
    urlInput.setAttribute('type', 'text')
    fireEvent.change(urlInput, { target: { value: 'not-a-url' } })
    // Dispatch submit on the form directly rather than clicking the button —
    // jsdom is flaky about implicit submission on button click, and submit is
    // what the handler actually listens for.
    const form = screen.getByRole('form', { name: /Настройки сайта/ })
    fireEvent.submit(form)
    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(/URL для YML должен быть корректным/)
    })
    expect(adminUpdateSettings).not.toHaveBeenCalled()
  })

  it('renders a server error message when the API fails', async () => {
    vi.mocked(adminUpdateSettings).mockRejectedValueOnce(
      new ApiError(400, 'validation_error', 'bad input'),
    )
    render(<SettingsForm initial={baseSettings} />)
    fireEvent.click(screen.getByRole('button', { name: /Сохранить/ }))
    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent('bad input')
    })
  })

  // --- Marketing section (homepage redesign) ---

  it('renders the Маркетинг section with all three editors', () => {
    render(<SettingsForm initial={baseSettings} />)
    expect(screen.getByRole('heading', { name: 'Маркетинг' })).toBeInTheDocument()
    expect(screen.getByLabelText(/Текст промо-полосы в шапке/)).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Доверие в шапке' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Отзывы' })).toBeInTheDocument()
  })

  it('appends a trust-strip row when "+ Добавить" is clicked', () => {
    render(<SettingsForm initial={baseSettings} />)
    // Two "+ Добавить" buttons exist (trust strip + testimonials). Pick the
    // first one — its enclosing block is the trust strip section.
    const addButtons = screen.getAllByRole('button', { name: /\+ Добавить/ })
    fireEvent.click(addButtons[0])
    expect(screen.getByTestId('trust-strip-row-0')).toBeInTheDocument()
    expect(screen.getByLabelText(/Иконка 1/)).toBeInTheDocument()
    expect(screen.getByLabelText(/Подпись 1/)).toBeInTheDocument()
  })

  it('removes a trust-strip row when "Удалить" is clicked', () => {
    render(
      <SettingsForm
        initial={{
          ...baseSettings,
          trustStripItems: [
            { icon: '🚚', label: 'Доставка' },
            { icon: '🔒', label: 'Безопасная оплата' },
          ],
        }}
      />,
    )
    expect(screen.getByTestId('trust-strip-row-0')).toBeInTheDocument()
    expect(screen.getByTestId('trust-strip-row-1')).toBeInTheDocument()
    // Two delete buttons in the trust-strip rows; click the first.
    const row0 = screen.getByTestId('trust-strip-row-0')
    fireEvent.click(within(row0).getByRole('button', { name: 'Удалить' }))
    // Now there's only one trust-strip row, and its label is the previous "1".
    expect(screen.queryByTestId('trust-strip-row-1')).not.toBeInTheDocument()
    expect(screen.getByLabelText(/Подпись 1/)).toHaveValue('Безопасная оплата')
  })

  it('hides the "+ Добавить" trust-strip button when 8 rows are present', () => {
    const eight = Array.from({ length: 8 }, (_, i) => ({
      icon: String(i),
      label: `Row ${i}`,
    }))
    render(<SettingsForm initial={{ ...baseSettings, trustStripItems: eight }} />)
    // The trust-strip section's "+ Добавить" should be gone, but the
    // testimonials one (empty list) should remain — so total count is 1.
    const addButtons = screen.getAllByRole('button', { name: /\+ Добавить/ })
    expect(addButtons).toHaveLength(1)
  })

  it('submits the patch including headerPromoText, trustStripItems, and testimonials', async () => {
    vi.mocked(adminUpdateSettings).mockResolvedValueOnce({
      ...baseSettings,
      headerPromoText: 'Промо',
      trustStripItems: [{ icon: '🚚', label: 'Доставка' }],
      testimonials: [{ quote: 'Топ', author: 'Анна', location: 'Москва', rating: 5 }],
    })
    render(<SettingsForm initial={baseSettings} />)

    fireEvent.change(screen.getByLabelText(/Текст промо-полосы в шапке/), {
      target: { value: 'Промо' },
    })
    // Add one trust strip row + fill it.
    const addButtons = screen.getAllByRole('button', { name: /\+ Добавить/ })
    fireEvent.click(addButtons[0])
    fireEvent.change(screen.getByLabelText(/Иконка 1/), {
      target: { value: '🚚' },
    })
    fireEvent.change(screen.getByLabelText(/Подпись 1/), {
      target: { value: 'Доставка' },
    })
    // Add one testimonial + fill it. Re-fetch the buttons because adding the
    // trust strip row didn't change the testimonials add-button.
    const addButtons2 = screen.getAllByRole('button', { name: /\+ Добавить/ })
    fireEvent.click(addButtons2[1])
    fireEvent.change(screen.getByLabelText(/Цитата 1/), {
      target: { value: 'Топ' },
    })
    fireEvent.change(screen.getByLabelText(/Автор 1/), {
      target: { value: 'Анна' },
    })
    fireEvent.change(screen.getByLabelText(/Город 1/), {
      target: { value: 'Москва' },
    })
    fireEvent.change(screen.getByLabelText(/Рейтинг 1/), {
      target: { value: '5' },
    })

    fireEvent.click(screen.getByRole('button', { name: /Сохранить/ }))
    await waitFor(() => {
      expect(adminUpdateSettings).toHaveBeenCalledTimes(1)
    })
    const arg = vi.mocked(adminUpdateSettings).mock.calls[0][0]
    expect(arg.headerPromoText).toBe('Промо')
    expect(arg.trustStripItems).toEqual([{ icon: '🚚', label: 'Доставка' }])
    expect(arg.testimonials).toEqual([
      { quote: 'Топ', author: 'Анна', location: 'Москва', rating: 5 },
    ])
  })

  // --- CloudPayments ---

  it('CloudPayments: поля уходят в сохранение', async () => {
    vi.mocked(adminUpdateSettings).mockResolvedValueOnce(baseSettings)
    render(<SettingsForm initial={baseSettings} />)

    fireEvent.click(
      screen.getByLabelText('Включить CloudPayments на чекауте (только доставка в ЕАЭС)'),
    )
    fireEvent.change(screen.getByLabelText('Режим CloudPayments'), { target: { value: 'live' } })
    fireEvent.change(screen.getByLabelText('Надбавка за способ оплаты, %'), {
      target: { value: '8' },
    })
    fireEvent.submit(screen.getByRole('form', { name: /Настройки сайта/ }))

    await waitFor(() => {
      expect(adminUpdateSettings).toHaveBeenCalledTimes(1)
    })
    expect(vi.mocked(adminUpdateSettings).mock.calls[0][0]).toMatchObject({
      cloudpaymentsEnabled: true,
      cloudpaymentsMode: 'live',
      cloudpaymentsSurchargePercent: 8,
    })
  })

  it.each(['16', '', '-1', '2.5'])(
    'CloudPayments: надбавка «%s» — ошибка поля, сохранение не уходит',
    async (value) => {
      render(<SettingsForm initial={baseSettings} />)
      fireEvent.change(screen.getByLabelText('Надбавка за способ оплаты, %'), {
        target: { value },
      })
      fireEvent.submit(screen.getByRole('form', { name: /Настройки сайта/ }))
      await waitFor(() => {
        expect(screen.getByRole('alert')).toHaveTextContent(
          'Надбавка за способ оплаты — целое число от 0 до 15.',
        )
      })
      expect(adminUpdateSettings).not.toHaveBeenCalled()
    },
  )

  // --- Химикоины ---

  it('Химикоины: рубильник и процент уходят в сохранение', async () => {
    vi.mocked(adminUpdateSettings).mockResolvedValueOnce(baseSettings)
    render(<SettingsForm initial={baseSettings} />)

    fireEvent.click(screen.getByLabelText('Химикоины включены'))
    fireEvent.change(screen.getByLabelText('Кэшбек, %'), { target: { value: '7' } })
    fireEvent.submit(screen.getByRole('form', { name: /Настройки сайта/ }))

    await waitFor(() => {
      expect(adminUpdateSettings).toHaveBeenCalledTimes(1)
    })
    expect(vi.mocked(adminUpdateSettings).mock.calls[0][0]).toMatchObject({
      coinsEnabled: true,
      coinsCashbackPercent: 7,
    })
  })

  it.each(['51', '', '-1', '2.5'])(
    'Химикоины: процент «%s» — ошибка, сохранение не уходит',
    async (value) => {
      render(<SettingsForm initial={baseSettings} />)
      fireEvent.change(screen.getByLabelText('Кэшбек, %'), { target: { value } })
      fireEvent.submit(screen.getByRole('form', { name: /Настройки сайта/ }))
      await waitFor(() => {
        expect(screen.getByRole('alert')).toHaveTextContent(
          'Кэшбек — целое число процентов от 0 до 50.',
        )
      })
      expect(adminUpdateSettings).not.toHaveBeenCalled()
    },
  )

  // --- Бонус за отзыв в Яндексе ---

  it('Бонус за отзыв: рубильник и ссылка уходят в сохранение', async () => {
    vi.mocked(adminUpdateSettings).mockResolvedValueOnce(baseSettings)
    render(<SettingsForm initial={baseSettings} />)

    fireEvent.click(screen.getByLabelText('Бонус за отзыв в Яндексе (500 химикоинов)'))
    fireEvent.change(screen.getByLabelText('Ссылка на отзывы в Яндексе'), {
      target: { value: ' https://yandex.ru/maps/org/x/reviews ' },
    })
    fireEvent.submit(screen.getByRole('form', { name: /Настройки сайта/ }))

    await waitFor(() => {
      expect(adminUpdateSettings).toHaveBeenCalledTimes(1)
    })
    expect(vi.mocked(adminUpdateSettings).mock.calls[0][0]).toMatchObject({
      reviewBonusEnabled: true,
      reviewBonusYandexUrl: 'https://yandex.ru/maps/org/x/reviews',
    })
  })

  it('Бонус за отзыв: поле ссылки не type=url (нативный пузырь не глушит русскую ошибку)', () => {
    render(<SettingsForm initial={baseSettings} />)
    const input = screen.getByLabelText('Ссылка на отзывы в Яндексе')
    expect(input).not.toHaveAttribute('type', 'url')
    expect(input).toHaveAttribute('inputmode', 'url')
  })

  it.each(['https://evil.example', 'http://yandex.ru/x', 'https://notyandex.ru', 'не ссылка'])(
    'Бонус за отзыв: ссылка «%s» — ошибка, сохранение не уходит',
    async (value) => {
      render(<SettingsForm initial={baseSettings} />)
      fireEvent.change(screen.getByLabelText('Ссылка на отзывы в Яндексе'), {
        target: { value },
      })
      fireEvent.submit(screen.getByRole('form', { name: /Настройки сайта/ }))
      await waitFor(() => {
        expect(screen.getByRole('alert')).toHaveTextContent(/yandex\.ru/)
      })
      expect(adminUpdateSettings).not.toHaveBeenCalled()
    },
  )

  // --- Новогодняя рулетка ---

  it('Рулетка: чекбокс отражает initial и уходит в сохранение', async () => {
    const { unmount } = render(
      <SettingsForm initial={{ ...baseSettings, rouletteEnabled: true }} />,
    )
    expect(screen.getByLabelText('Новогодняя рулетка')).toBeChecked()
    unmount()

    vi.mocked(adminUpdateSettings).mockResolvedValueOnce(baseSettings)
    render(<SettingsForm initial={baseSettings} />)
    const box = screen.getByLabelText('Новогодняя рулетка')
    expect(box).not.toBeChecked()
    fireEvent.click(box)
    fireEvent.submit(screen.getByRole('form', { name: /Настройки сайта/ }))
    await waitFor(() => {
      expect(adminUpdateSettings).toHaveBeenCalledTimes(1)
    })
    expect(vi.mocked(adminUpdateSettings).mock.calls[0][0]).toMatchObject({ rouletteEnabled: true })
  })

  it('Рулетка: подсказка про окно для всех посетителей и 7 дней на приз', () => {
    render(<SettingsForm initial={baseSettings} />)
    expect(
      screen.getByText(
        'Окно рулетки для всех посетителей витрины. Выключение прячет окно и запрещает новые спины; выпавшие призы можно забрать 7 дней.',
      ),
    ).toBeInTheDocument()
    expect(screen.queryByText(/2900/)).not.toBeInTheDocument()
  })

  describe('плавающая кнопка сохранения', () => {
    it('кнопка закреплена в углу экрана', () => {
      render(<SettingsForm initial={baseSettings} />)
      const bar = screen.getByRole('button', { name: 'Сохранить' }).closest('[data-save-bar]')
      expect(bar).toHaveClass('fixed')
    })

    it('Ctrl+S сохраняет настройки', async () => {
      vi.mocked(adminUpdateSettings).mockResolvedValueOnce(baseSettings)
      render(<SettingsForm initial={baseSettings} />)
      fireEvent.keyDown(window, { key: 's', code: 'KeyS', ctrlKey: true })
      await waitFor(() => expect(adminUpdateSettings).toHaveBeenCalledTimes(1))
    })
  })
})
