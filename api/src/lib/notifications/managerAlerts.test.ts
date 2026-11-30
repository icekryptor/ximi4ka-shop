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

describe('сбой СДЭК и письмо с треком', () => {
  it('сбой СДЭК без текста ошибки — сигнал без пустой строки «СДЭК:»', () => {
    const text = managerAlertText(order, 'cdek:failed')
    expect(text).toContain('не создан в СДЭК')
    expect(text).toContain('«Создать в СДЭК»')
    expect(text).not.toContain('СДЭК: ')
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

describe('рулетка: спин не проходит', () => {
  it('сигнал в Telegram менеджеру', () => {
    expect(channelsForEvent('roulette:stuck')).toEqual(['telegram'])
    expect(isManagerAlert('roulette:stuck')).toBe(true)
  })

  it('текст: заказ оплачен, СДЭК и карточка ждут спина, через час уйдёт без приза', () => {
    const text = managerAlertText(order, 'roulette:stuck')
    expect(text).toContain('XM-2026-00042')
    expect(text).toContain('рулетк')
    expect(text).toContain('Заказ оплачен')
    expect(text).toMatch(/без приза/)
    expect(text).toContain('60 минут')
    expect(text).toContain('Иван &lt;script&gt;')
    expect(text).not.toContain('Яндекс')
  })
})
