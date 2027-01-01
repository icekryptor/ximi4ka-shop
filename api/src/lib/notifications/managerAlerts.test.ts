import { describe, it, expect } from 'vitest'
import { channelsForEvent, isManagerAlert } from './outbox.js'
import { managerAlertText, trackEmail } from './format.js'

const order = {
  orderNumber: 'XM-2026-00042',
  customerName: 'Иван <script>',
  customerPhone: '+79991234567',
  totalRub: 1850,
  externalOrderId: 'ya-order-1',
}

describe('сигналы менеджеру по заказам из Яндекса', () => {
  it('уходят только в Telegram', () => {
    expect(channelsForEvent('ycp:on_delivery')).toEqual(['telegram'])
    expect(channelsForEvent('ycp:cancel_after_ship')).toEqual(['telegram'])
    expect(isManagerAlert('ycp:on_delivery')).toBe(true)
    expect(isManagerAlert('status:paid')).toBe(false)
    expect(channelsForEvent('status:paid')).toEqual(['sheets', 'telegram'])
  })

  it('сбой СДЭК — сигнал в Telegram, трек — письмо покупателю', () => {
    expect(channelsForEvent('cdek:failed')).toEqual(['telegram'])
    expect(isManagerAlert('cdek:failed')).toBe(true)
    expect(channelsForEvent('cdek:track')).toEqual(['email'])
    expect(isManagerAlert('cdek:track')).toBe(false)
  })

  it('оплата при получении: что случилось и что делать', () => {
    const text = managerAlertText(order, 'ycp:on_delivery')
    expect(text).toContain('XM-2026-00042')
    expect(text).toContain('оплатой при получении')
    expect(text).toContain('ya-order-1')
    expect(text).toContain('Иван &lt;script&gt;')
  })

  it('отмена оплаченного заказа: не отгружать, отменить СДЭК вручную, проверить возврат', () => {
    const text = managerAlertText({ ...order, externalOrderId: null }, 'ycp:cancel_after_ship')
    expect(text).toContain('Яндекс отменил оплаченный заказ')
    expect(text).toContain('Не отгружайте его')
    expect(text).toContain('отмените её в СДЭК вручную')
    expect(text).toContain('возврат')
    expect(text).not.toContain('Заказ в Яндексе')
  })
})

describe('второй приз рулетки (R3)', () => {
  it('сигнал только в Telegram: строка приза осталась, решает менеджер', () => {
    expect(channelsForEvent('roulette:double_prize')).toEqual(['telegram'])
    expect(isManagerAlert('roulette:double_prize')).toBe(true)
    const text = managerAlertText(order, 'roulette:double_prize')
    expect(text).toContain('XM-2026-00042')
    expect(text).toContain('второй приз рулетки')
    expect(text).toContain('строка приза рулетки')
    expect(text).toContain('ушёл в другой заказ или истёк')
    expect(text).toContain('на этот номер телефона приз уже есть в другом заказе')
    // M3: заказ придержан от СДЭК до кнопки в админке
    expect(text).toContain('Заказ придержан: в СДЭК он сам не уйдёт')
    expect(text).toContain('«Создать в СДЭК» в админке')
    expect(text).toContain('Иван &lt;script&gt;')
    expect(text).not.toContain('Яндекс')
  })
})

describe('сбой СДЭК и письмо с треком', () => {
  it('сбой СДЭК без текста ошибки — сигнал без пустой строки «СДЭК:»', () => {
    const text = managerAlertText(order, 'cdek:failed')
    expect(text).toContain('не создан в СДЭК')
    expect(text).toContain('«Создать в СДЭК»')
    expect(text).not.toContain('СДЭК: ')
  })

  it('письмо о предзаказе не обещает, что посылка уже в СДЭК, и называет дату', () => {
    const preorderOrder = {
      orderNumber: 'XM-2026-00042',
      customerName: 'Анна',
      customerEmail: 'buyer@example.com',
      publicToken: 'tok',
      items: [
        {
          productSnapshot: {
            name: 'Набор',
            sku: null,
            priceRub: 1,
            preorderShipOn: '2027-01-14',
          },
        },
      ],
    }
    const urls = { webOrigin: '', trackingUrl: 'https://www.cdek.ru/' }
    const mail = trackEmail(preorderOrder, '10325990882', urls, new Date('2027-01-13T20:59:59Z'))
    // Оплатили уже после даты отправки — обещать прошедшее число нельзя.
    const late = trackEmail(preorderOrder, '10325990882', urls, new Date('2027-01-13T21:00:00Z'))
    expect(late.text).toContain('передан в СДЭК')
    expect(late.text).not.toContain('14 января')
    for (const body of [mail.text, mail.html]) {
      expect(body).toContain('Отправим его 14 января')
      expect(body).not.toContain('передан в СДЭК')
    }
  })

  it('письмо без WEB_ORIGIN — без ссылки на заказ, ссылка СДЭК на месте', () => {
    const mail = trackEmail(
      {
        orderNumber: 'XM-2026-00042',
        customerName: '  ',
        customerEmail: ' buyer@example.com ',
        publicToken: 'tok',
      },
      '10325990882',
      { webOrigin: '', trackingUrl: 'https://www.cdek.ru/ru/tracking?order_id=10325990882' },
    )
    expect(mail.to).toBe('buyer@example.com')
    expect(mail.text.startsWith('Здравствуйте!')).toBe(true)
    expect(mail.text).not.toContain('Страница заказа')
    expect(mail.html).not.toContain('#t=')
    expect(mail.text).toContain('https://www.cdek.ru/ru/tracking?order_id=10325990882')
    expect(mail.text).not.toMatch(/\n\n\n/)
  })
})

describe('второе списание за оплаченный заказ', () => {
  it('сигнал только в Telegram: что случилось и что вернуть', () => {
    expect(channelsForEvent('payment:duplicate')).toEqual(['telegram'])
    expect(isManagerAlert('payment:duplicate')).toBe(true)
    const text = managerAlertText(order, 'payment:duplicate')
    expect(text).toContain('XM-2026-00042')
    expect(text).toContain('оплачен дважды')
    expect(text).toContain('верните его покупателю')
    expect(text).toContain('Иван &lt;script&gt;')
  })
})
