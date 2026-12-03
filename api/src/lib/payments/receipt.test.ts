import { describe, it, expect, vi, afterEach } from 'vitest'
import type { Order } from '../../entities/Order.js'
import type { OrderItem } from '../../entities/OrderItem.js'
import { buildReceipt, parseReceiptConfig, spreadDiscount, type ReceiptConfig } from './receipt.js'

const CFG: ReceiptConfig = { taxation: 'usn_income', tax: 'none' }

function item(overrides: Partial<OrderItem> = {}): OrderItem {
  return {
    quantity: 2,
    unitPriceRub: 1500,
    lineTotalRub: 3000,
    productSnapshot: { name: 'Набор «Химичка»', sku: null, priceRub: 1500 },
    ...overrides,
  } as OrderItem
}

function order(overrides: Partial<Order> = {}): Order {
  return {
    orderNumber: 'XM-2026-00001',
    totalRub: 3450,
    shippingRub: 450,
    customerPhone: '+79001234567',
    customerEmail: 'buyer@example.com',
    items: [item()],
    ...overrides,
  } as Order
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('buildReceipt', () => {
  it('builds items in kopecks, adds delivery as a service, and sums to the order total', () => {
    const receipt = buildReceipt(order(), CFG)
    expect(receipt).toEqual({
      Email: 'buyer@example.com',
      Taxation: 'usn_income',
      Items: [
        {
          Name: 'Набор «Химичка»',
          Price: 150000,
          Quantity: 2,
          Amount: 300000,
          Tax: 'none',
          PaymentMethod: 'full_payment',
          PaymentObject: 'commodity',
        },
        {
          Name: 'Доставка',
          Price: 45000,
          Quantity: 1,
          Amount: 45000,
          Tax: 'none',
          PaymentMethod: 'full_payment',
          PaymentObject: 'service',
        },
      ],
    })
    expect(receipt.Items.reduce((sum, i) => sum + i.Amount, 0)).toBe(3450 * 100)
  })

  it('leaves the free gift line out of the receipt and still sums to the order total', () => {
    const gift = item({
      isGift: true,
      quantity: 1,
      unitPriceRub: 0,
      lineTotalRub: 0,
      productSnapshot: { name: 'Йодат калия', sku: 'KIO3', priceRub: 249 },
    })
    const receipt = buildReceipt(order({ items: [item(), gift] }), CFG)
    expect(receipt.Items.map((i) => i.Name)).toEqual(['Набор «Химичка»', 'Доставка'])
    expect(receipt.Items.reduce((sum, i) => sum + i.Amount, 0)).toBe(3450 * 100)
  })

  it('uses the configured taxation and VAT rate', () => {
    const receipt = buildReceipt(order(), { taxation: 'osn', tax: 'vat22' })
    expect(receipt.Taxation).toBe('osn')
    expect(receipt.Items.every((i) => i.Tax === 'vat22')).toBe(true)
  })

  it('omits delivery when it is free', () => {
    const receipt = buildReceipt(order({ shippingRub: 0, totalRub: 3000 }), CFG)
    expect(receipt.Items.map((i) => i.Name)).toEqual(['Набор «Химичка»'])
  })

  it('splits a line that does not divide evenly into two, keeping the quantity and the sum', () => {
    const receipt = buildReceipt(
      order({
        shippingRub: 0,
        totalRub: 1001,
        items: [item({ quantity: 3, unitPriceRub: 334, lineTotalRub: 1001 })],
      }),
      CFG,
    )
    expect(receipt.Items).toHaveLength(2)
    const [head, rest] = receipt.Items
    expect(head).toMatchObject({ Price: 33366, Quantity: 2, Amount: 66732 })
    expect(rest).toMatchObject({ Price: 33368, Quantity: 1, Amount: 33368 })
    expect(head.Quantity + rest.Quantity).toBe(3)
    for (const line of receipt.Items) expect(line.Price * line.Quantity).toBe(line.Amount)
    expect(head.Amount + rest.Amount).toBe(100100)
  })

  it('falls back to unit price × quantity for orders without a line total', () => {
    const receipt = buildReceipt(
      order({
        shippingRub: 0,
        totalRub: 3000,
        items: [item({ lineTotalRub: null })],
      }),
      CFG,
    )
    expect(receipt.Items[0]).toMatchObject({ Price: 150000, Quantity: 2, Amount: 300000 })
  })

  it('cuts long product names to 128 characters without splitting an emoji', () => {
    const plain = buildReceipt(
      order({
        shippingRub: 0,
        totalRub: 3000,
        items: [item({ productSnapshot: { name: 'я'.repeat(200), sku: null, priceRub: 1500 } })],
      }),
      CFG,
    )
    expect(plain.Items[0].Name).toHaveLength(128)

    const emoji = buildReceipt(
      order({
        shippingRub: 0,
        totalRub: 3000,
        items: [
          item({ productSnapshot: { name: `${'я'.repeat(127)}🧪🧪`, sku: null, priceRub: 1 } }),
        ],
      }),
      CFG,
    )
    expect(Array.from(emoji.Items[0].Name)).toHaveLength(128)
    expect(emoji.Items[0].Name.endsWith('🧪')).toBe(true)
    expect(emoji.Items[0].Name).not.toMatch(/[\ud800-\udbff](?![\udc00-\udfff])/)
  })

  it('uses the phone, normalised to +7XXXXXXXXXX, when there is no email', () => {
    for (const raw of ['8 (900) 123-45-67', '+7 900 123 45 67', '9001234567', '79001234567']) {
      const receipt = buildReceipt(order({ customerEmail: '', customerPhone: raw }), CFG)
      expect(receipt.Phone).toBe('+79001234567')
      expect(receipt.Email).toBeUndefined()
    }
  })

  it('refuses a phone that is not a single Russian number', () => {
    for (const raw of [
      '8 900 123-45-67, доб. 12',
      '+7 900 123-45-67 / +7 911 222-33-44',
      '+1 202 555 0100',
    ]) {
      expect(() => buildReceipt(order({ customerEmail: '', customerPhone: raw }), CFG)).toThrow(
        /contact/i,
      )
    }
  })

  it('uses the phone when the email is longer than the bank allows (64)', () => {
    const longEmail = `${'a'.repeat(60)}@example.com`
    const receipt = buildReceipt(order({ customerEmail: longEmail }), CFG)
    expect(receipt.Email).toBeUndefined()
    expect(receipt.Phone).toBe('+79001234567')
    expect(
      buildReceipt(order({ customerEmail: `${'a'.repeat(52)}@example.com` }), CFG).Email,
    ).toHaveLength(64)
  })

  it('throws when there is no email and the phone is unusable', () => {
    expect(() => buildReceipt(order({ customerEmail: '', customerPhone: '12-34' }), CFG)).toThrow(
      /contact/i,
    )
  })

  describe('промокод', () => {
    const two = [
      item({ quantity: 1, unitPriceRub: 1000, lineTotalRub: 1000 }),
      item({
        quantity: 3,
        unitPriceRub: 111,
        lineTotalRub: 333,
        productSnapshot: { name: 'Реактив', sku: null, priceRub: 111 },
      }),
    ]

    it('spreads the discount over the goods lines, delivery stays whole', () => {
      // 1333 − 67 (5%) + 350 доставка = 1616
      const receipt = buildReceipt(
        order({ items: two, promoDiscountRub: 67, shippingRub: 350, totalRub: 1616 }),
        CFG,
      )
      const sum = receipt.Items.reduce((s, i) => s + i.Amount, 0)
      expect(sum).toBe(1616 * 100)
      for (const line of receipt.Items) expect(line.Price * line.Quantity).toBe(line.Amount)
      expect(receipt.Items.at(-1)).toMatchObject({ Name: 'Доставка', Amount: 35000 })
      const goods = receipt.Items.filter((i) => i.PaymentObject === 'commodity')
      expect(goods.reduce((s, i) => s + i.Amount, 0)).toBe((1333 - 67) * 100)
    })

    it('keeps the discount off the free gift line', () => {
      const gift = item({
        isGift: true,
        quantity: 1,
        unitPriceRub: 0,
        lineTotalRub: 0,
        productSnapshot: { name: 'Йодат калия', sku: 'KIO3', priceRub: 249 },
      })
      const receipt = buildReceipt(
        order({
          items: [item({ quantity: 1, unitPriceRub: 3000, lineTotalRub: 3000 }), gift],
          promoDiscountRub: 150,
          shippingRub: 0,
          totalRub: 2850,
        }),
        CFG,
      )
      expect(receipt.Items).toHaveLength(1)
      expect(receipt.Items[0].Amount).toBe(285000)
    })

    const goods = (rub: number) => item({ quantity: 1, unitPriceRub: rub, lineTotalRub: rub })
    const addon = (name: string, rub: number) =>
      item({
        quantity: 1,
        unitPriceRub: rub,
        lineTotalRub: rub,
        productSnapshot: { name, sku: null, priceRub: rub, isAddon: true },
      })

    it('открытка в чеке целиком, сумма = total', () => {
      const r = buildReceipt(
        order({
          items: [goods(3000), addon('Открытка', 50)],
          promoDiscountRub: 150,
          shippingRub: 0,
          totalRub: 2900,
        }),
        CFG,
      )
      expect(r.Items.map((i) => i.Amount)).toEqual([285000, 5000])
    })

    it('неровная партия + добавка + промокод: сумма строк = total', () => {
      const batch = item({
        quantity: 21,
        unitPriceRub: 15,
        lineTotalRub: 313,
        productSnapshot: { name: 'Пробирки', sku: null, priceRub: 15 },
      })
      const r = buildReceipt(
        order({
          items: [batch, goods(1000), addon('Подарочная упаковка', 200)],
          promoDiscountRub: 67,
          shippingRub: 350,
          totalRub: 313 + 1000 - 67 + 200 + 350,
        }),
        CFG,
      )
      expect(r.Items.reduce((s, i) => s + i.Amount, 0)).toBe((313 + 1000 - 67 + 200 + 350) * 100)
      expect(r.Items.find((i) => i.Name === 'Подарочная упаковка')?.Amount).toBe(20000)
      for (const line of r.Items) expect(line.Price * line.Quantity).toBe(line.Amount)
    })

    it('still throws when order total ignores the discount', () => {
      expect(() =>
        buildReceipt(
          order({ items: two, promoDiscountRub: 67, shippingRub: 350, totalRub: 1683 }),
          CFG,
        ),
      ).toThrow(/sum/i)
    })
  })

  it('throws when the lines do not add up to the order total', () => {
    expect(() => buildReceipt(order({ totalRub: 9999 }), CFG)).toThrow(/sum/i)
  })

  it('throws when the order has no items loaded', () => {
    expect(() => buildReceipt(order({ items: undefined }), CFG)).toThrow(/items/i)
    expect(() => buildReceipt(order({ items: [] }), CFG)).toThrow(/items/i)
  })
})

describe('spreadDiscount', () => {
  it('скидка не трогает строки вне eligible', () => {
    expect(spreadDiscount([1000, 50], 50, [true, false])).toEqual([950, 50])
  })
  it('без eligible поведение прежнее', () => {
    expect(spreadDiscount([1000, 50], 50)).toEqual([952, 48])
  })
  it('скидка больше суммы допустимых строк режется до неё', () => {
    expect(spreadDiscount([100, 50], 500, [true, false])).toEqual([0, 50])
  })
  it('все строки не допускаются — без изменений', () => {
    expect(spreadDiscount([100, 50], 30, [false, false])).toEqual([100, 50])
  })
})

describe('parseReceiptConfig', () => {
  it('defaults to USN income and no VAT', () => {
    expect(parseReceiptConfig({})).toEqual({ taxation: 'usn_income', tax: 'none' })
  })

  it('knows the calculated VAT rates too', () => {
    expect(parseReceiptConfig({ TBANK_RECEIPT_TAX: 'vat105' } as NodeJS.ProcessEnv).tax).toBe(
      'vat105',
    )
  })

  it('reads TBANK_TAXATION and TBANK_RECEIPT_TAX', () => {
    expect(
      parseReceiptConfig({
        TBANK_TAXATION: 'osn',
        TBANK_RECEIPT_TAX: 'vat22',
      } as NodeJS.ProcessEnv),
    ).toEqual({ taxation: 'osn', tax: 'vat22' })
  })

  it('accepts any letter case', () => {
    expect(
      parseReceiptConfig({
        TBANK_TAXATION: ' OSN ',
        TBANK_RECEIPT_TAX: 'VAT22',
      } as NodeJS.ProcessEnv),
    ).toEqual({ taxation: 'osn', tax: 'vat22' })
  })

  it('refuses an unknown value instead of filing a receipt under the default', () => {
    expect(() => parseReceiptConfig({ TBANK_TAXATION: 'usn' } as NodeJS.ProcessEnv)).toThrow(
      /TBANK_TAXATION/,
    )
    expect(() => parseReceiptConfig({ TBANK_RECEIPT_TAX: '20%' } as NodeJS.ProcessEnv)).toThrow(
      /TBANK_RECEIPT_TAX/,
    )
  })
})
