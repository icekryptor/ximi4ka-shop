import { describe, it, expect, vi } from 'vitest'
import { CdekError } from '../cdek/client.js'
import { DeliveryUnavailableError, quoteDelivery, deliveryConfigFromEnv } from './quote.js'
import type { ShippingPackage } from '@ximi4ka-shop/shared'

const packages: ShippingPackage[] = [
  {
    box: 'large',
    weightG: 1300,
    lengthCm: 40,
    widthCm: 32,
    heightCm: 8,
    estimated: false,
    items: [],
  },
]
const config = deliveryConfigFromEnv({})
const pvz = {
  method: 'cdek_pvz' as const,
  cityCode: 270,
  deliveryPointCode: 'NSK1',
  address: 'ул. Кривощековская, 15',
}
const courier = {
  method: 'cdek_courier' as const,
  cityCode: 270,
  address: 'Новосибирск, ул. Большевистская, 101',
}

// 11 ноября 2026, 15:00 по Москве.
const now = () => new Date('2026-11-11T12:00:00Z')

function cdekReturning(result: unknown) {
  return { post: vi.fn().mockResolvedValue(result) }
}

describe('quoteDelivery', () => {
  it('ниже порога — покупатель платит цену СДЭК, округлённую вверх до рубля', async () => {
    const cdek = cdekReturning({ total_sum: 412.3, period_min: 3, period_max: 5 })
    const quote = await quoteDelivery(
      { destination: pvz, subtotalRub: 1500, packages },
      { cdek, config },
    )
    expect(quote).toEqual({
      method: 'cdek_pvz',
      tariffCode: 136,
      customerPriceRub: 413,
      cdekPriceRub: 413,
      periodMin: 3,
      periodMax: 5,
      free: false,
      source: 'cdek',
    })
  })

  it('ПВЗ от 3000 ₽ — бесплатно для покупателя, стоимость СДЭК всё равно известна', async () => {
    const cdek = cdekReturning({ total_sum: 412, period_min: 3, period_max: 5 })
    const quote = await quoteDelivery(
      { destination: pvz, subtotalRub: 3000, packages },
      { cdek, config },
    )
    expect(quote).toMatchObject({ customerPriceRub: 0, cdekPriceRub: 412, free: true })
  })

  it('курьер бесплатен только от 5000 ₽', async () => {
    const cdek = cdekReturning({ total_sum: 600, period_min: 2, period_max: 4 })
    const at4000 = await quoteDelivery(
      { destination: courier, subtotalRub: 4000, packages },
      { cdek, config },
    )
    const at5000 = await quoteDelivery(
      { destination: courier, subtotalRub: 5000, packages },
      { cdek, config },
    )
    expect(at4000).toMatchObject({ tariffCode: 137, customerPriceRub: 600, free: false })
    expect(at5000).toMatchObject({ customerPriceRub: 0, free: true })
  })

  it('отправляет в калькулятор места с весом в граммах и габаритами в см', async () => {
    const cdek = cdekReturning({ total_sum: 400 })
    await quoteDelivery({ destination: pvz, subtotalRub: 100, packages }, { cdek, config, now })
    expect(cdek.post).toHaveBeenCalledWith('/calculator/tariff', {
      tariff_code: 136,
      // Сутки на сборку: СДЭК считает срок от дня, когда получит посылку.
      date: '2026-11-12T12:00:00+0300',
      from_location: { code: 44 },
      to_location: { code: 270 },
      packages: [{ weight: 1300, length: 40, width: 32, height: 8 }],
    })
  })

  it('срок — в календарных днях, если СДЭК их назвал', async () => {
    const cdek = cdekReturning({
      total_sum: 400,
      period_min: 2,
      period_max: 3,
      calendar_min: 4,
      calendar_max: 5,
    })
    const quote = await quoteDelivery(
      { destination: pvz, subtotalRub: 100, packages },
      { cdek, config },
    )
    expect(quote).toMatchObject({ periodMin: 4, periodMax: 5 })
  })

  it('товар ещё не поступил — срок сдвинут на delayDays, цена та же', async () => {
    const cdek = cdekReturning({ total_sum: 400, calendar_min: 4, calendar_max: 5 })
    const quote = await quoteDelivery(
      { destination: pvz, subtotalRub: 100, packages, delayDays: 2 },
      { cdek, config },
    )
    expect(quote).toMatchObject({ periodMin: 6, periodMax: 7, customerPriceRub: 400 })
  })

  it('календарный срок назван наполовину — рабочие дни к нему не подмешиваем', async () => {
    const cdek = cdekReturning({ total_sum: 400, period_min: 2, period_max: 3, calendar_min: 4 })
    const quote = await quoteDelivery(
      { destination: pvz, subtotalRub: 100, packages },
      { cdek, config },
    )
    expect(quote).toMatchObject({ periodMin: 4, periodMax: null })
  })

  it('курьеру передаёт адрес получателя', async () => {
    const cdek = cdekReturning({ total_sum: 400 })
    await quoteDelivery({ destination: courier, subtotalRub: 100, packages }, { cdek, config })
    expect(cdek.post.mock.calls[0][1].to_location).toEqual({
      code: 270,
      address: 'Новосибирск, ул. Большевистская, 101',
    })
  })

  it('СДЭК не ответил — фиксированная ставка, чекаут не падает', async () => {
    const cdek = { post: vi.fn().mockRejectedValue(new CdekError(0, 'network_error', 'timeout')) }
    const quote = await quoteDelivery(
      { destination: pvz, subtotalRub: 1000, packages },
      { cdek, config },
    )
    expect(quote).toMatchObject({ customerPriceRub: 350, cdekPriceRub: null, source: 'fallback' })
  })

  it('СДЭК не ответил, но заказ от порога — всё равно бесплатно', async () => {
    const cdek = { post: vi.fn().mockRejectedValue(new Error('boom')) }
    const quote = await quoteDelivery(
      { destination: pvz, subtotalRub: 3500, packages },
      { cdek, config },
    )
    expect(quote).toMatchObject({ customerPriceRub: 0, free: true, source: 'fallback' })
  })

  // Так отвечает калькулятор СДЭК (песочница api.edu.cdek.ru, 28.11.2026, тариф
  // 136 в Анадырь), и тот же текст пришёл с прода по заказу XM-2026-00153.
  const tariffUnavailable = () =>
    new CdekError(
      400,
      'err_result_service_empty',
      'По данному направлению при заданных условиях выбранный тариф недоступен',
      [
        {
          code: 'err_result_service_empty',
          additional_code: '0xBC236B02',
          message: 'По данному направлению при заданных условиях выбранный тариф недоступен',
        },
      ],
    )

  it('СДЭК ответил «тариф недоступен» — не цена по запасной ставке, а отказ', async () => {
    const cdek = { post: vi.fn().mockRejectedValue(tariffUnavailable()) }
    const err = await quoteDelivery(
      { destination: pvz, subtotalRub: 1000, packages },
      { cdek, config },
    ).catch((e: unknown) => e)
    expect(err).toBeInstanceOf(DeliveryUnavailableError)
    expect(err).toMatchObject({
      method: 'cdek_pvz',
      tariffCode: 136,
      cdekCode: 'err_result_service_empty',
    })
    expect((err as Error).message).toMatch(/СДЭК не доставляет/)
  })

  it('отказ и от порога бесплатной доставки: бесплатно туда, куда СДЭК не везёт, нельзя', async () => {
    const cdek = { post: vi.fn().mockRejectedValue(tariffUnavailable()) }
    await expect(
      quoteDelivery({ destination: courier, subtotalRub: 9000, packages }, { cdek, config }),
    ).rejects.toMatchObject({ method: 'cdek_courier', tariffCode: 137 })
  })

  it('нет склада СДЭК в городе (err_pvz_with_tariff_mistake) — тоже недоступно', async () => {
    const err = new CdekError(400, 'err_pvz_with_tariff_mistake', 'склада нет', [
      { code: 'err_pvz_with_tariff_mistake', message: 'склада нет' },
    ])
    const cdek = { post: vi.fn().mockRejectedValue(err) }
    await expect(
      quoteDelivery({ destination: pvz, subtotalRub: 1000, packages }, { cdek, config }),
    ).rejects.toBeInstanceOf(DeliveryUnavailableError)
  })

  it.each([
    ['5xx', new CdekError(502, 'http_error', 'СДЭК ответил 502')],
    ['429', new CdekError(429, 'too_many_requests', 'лимит')],
    ['401', new CdekError(401, 'unauthorized', 'токен')],
    ['403', new CdekError(403, 'forbidden', 'нет доступа')],
    ['408', new CdekError(408, 'timeout', 'долго')],
    ['токен не выдан', new CdekError(400, 'auth_failed', 'СДЭК не выдал токен')],
    ['4xx без тела', new CdekError(404, 'http_error', 'СДЭК ответил 404')],
    ['сеть', new CdekError(0, 'network_error', 'СДЭК недоступен')],
    // Ошибка в нашем запросе (вес, габариты, дата) — не «СДЭК туда не возит»:
    // запрет оформления для всех покупателей хуже запасной ставки.
    [
      'ошибка нашего запроса',
      new CdekError(400, 've_calc_weight', 'вес', [{ code: 've_calc_weight', message: 'вес' }]),
    ],
    ['город не распознан', new CdekError(400, 'v2_recipient_location_not_recognized', 'город')],
  ])('СДЭК недоступен (%s) — по-прежнему запасная ставка', async (_name, error) => {
    const cdek = { post: vi.fn().mockRejectedValue(error) }
    const quote = await quoteDelivery(
      { destination: pvz, subtotalRub: 1000, packages },
      { cdek, config },
    )
    expect(quote).toMatchObject({ customerPriceRub: 350, source: 'fallback' })
  })
})

describe('deliveryConfigFromEnv', () => {
  it('по умолчанию — отправка из Москвы, тарифы 136 (ПВЗ) и 137 (курьер)', () => {
    expect(deliveryConfigFromEnv({})).toEqual({
      fromCityCode: 44,
      tariffPvz: 136,
      tariffCourier: 137,
    })
  })

  it('читает переопределения из окружения', () => {
    expect(
      deliveryConfigFromEnv({
        CDEK_FROM_CITY_CODE: '270',
        CDEK_TARIFF_PVZ: '234',
        CDEK_TARIFF_COURIER: '233',
      }),
    ).toEqual({ fromCityCode: 270, tariffPvz: 234, tariffCourier: 233 })
  })
})
