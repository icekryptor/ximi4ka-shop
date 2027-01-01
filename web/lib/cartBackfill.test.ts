import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest'

const getPublishedProduct = vi.fn()
vi.mock('./api', () => ({ getPublishedProduct: (slug: string) => getPublishedProduct(slug) }))

import {
  backfillCartCategories,
  loadCart,
  refreshCartPrices,
  removeFromCart,
  resetCategoryCacheForTests,
  saveCart,
  type CartItem,
} from './cart'

const item = (slug: string, extra: Partial<CartItem> = {}): CartItem => ({
  productId: `id-${slug}`,
  slug,
  name: slug,
  priceRub: 100,
  quantity: 5,
  ...extra,
})

beforeEach(() => {
  window.localStorage.clear()
  getPublishedProduct.mockReset()
  resetCategoryCacheForTests()
})
afterEach(() => {
  window.localStorage.clear()
})

describe('backfillCartCategories', () => {
  it('fetches categories for items that lack them and saves them in the cart', async () => {
    saveCart([item('sulfate'), item('soda', { categories: ['reagents'] })])
    getPublishedProduct.mockResolvedValue({ categorySlugs: ['reagents'] })

    await backfillCartCategories()

    expect(getPublishedProduct).toHaveBeenCalledTimes(1)
    expect(getPublishedProduct).toHaveBeenCalledWith('sulfate')
    expect(loadCart().find((i) => i.slug === 'sulfate')?.categories).toEqual(['reagents'])
  })

  it('does not request the same slug twice', async () => {
    saveCart([item('once')])
    getPublishedProduct.mockResolvedValue({ categorySlugs: [] })

    await Promise.all([backfillCartCategories(), backfillCartCategories()])

    expect(getPublishedProduct).toHaveBeenCalledTimes(1)
  })

  it('survives a failed request and keeps the item as is', async () => {
    saveCart([item('broken')])
    getPublishedProduct.mockRejectedValue(new Error('offline'))

    await expect(backfillCartCategories()).resolves.toBeUndefined()

    expect(loadCart()[0].categories).toBeUndefined()
  })
  it('повторно добавленный без категорий товар получает их из кэша без сети', async () => {
    saveCart([item('again')])
    getPublishedProduct.mockResolvedValue({ categorySlugs: ['reagents'] })
    await backfillCartCategories()
    expect(getPublishedProduct).toHaveBeenCalledTimes(1)

    // Удалили и добавили снова — уже без категорий.
    saveCart(removeFromCart(loadCart(), 'id-again'))
    saveCart([item('again')])
    expect(loadCart()[0].categories).toBeUndefined()

    await backfillCartCategories()

    expect(getPublishedProduct).toHaveBeenCalledTimes(1)
    expect(loadCart()[0].categories).toEqual(['reagents'])
  })

  it('после неудачного запроса следующий вызов пробует снова', async () => {
    saveCart([item('flaky')])
    getPublishedProduct.mockRejectedValueOnce(new Error('offline'))
    await backfillCartCategories()
    expect(loadCart()[0].categories).toBeUndefined()

    getPublishedProduct.mockResolvedValueOnce({ categorySlugs: ['equipment'] })
    await backfillCartCategories()

    expect(getPublishedProduct).toHaveBeenCalledTimes(2)
    expect(loadCart()[0].categories).toEqual(['equipment'])
  })
})

describe('refreshCartPrices', () => {
  it('ставит текущую цену и цену «до», количество и категории не трогает', async () => {
    saveCart([item('kit', { categories: ['kits'] })])
    getPublishedProduct.mockResolvedValue({ priceRub: 85, compareAtPriceRub: 100 })
    await refreshCartPrices()
    expect(loadCart()).toEqual([
      item('kit', { categories: ['kits'], priceRub: 85, compareAtPriceRub: 100 }),
    ])
  })

  it('категории обновляются: от них зависит оптовая скидка', async () => {
    saveCart([item('kit', { categories: ['reagents'] })])
    getPublishedProduct.mockResolvedValue({
      priceRub: 100,
      compareAtPriceRub: null,
      categorySlugs: ['print'],
    })
    await refreshCartPrices()
    expect(loadCart()[0]!.categories).toEqual(['print'])
  })

  it('скидка закончилась — обычная цена, зачёркнутой нет', async () => {
    saveCart([item('kit', { priceRub: 85, compareAtPriceRub: 100 })])
    getPublishedProduct.mockResolvedValue({ priceRub: 100, compareAtPriceRub: null })
    await refreshCartPrices()
    expect(loadCart()).toEqual([item('kit')])
  })

  it('удалённое за время запроса не возвращается; ошибка сети не портит корзину', async () => {
    saveCart([item('gone'), item('offline')])
    getPublishedProduct.mockImplementation(async (slug: string) => {
      if (slug === 'offline') throw new Error('network')
      saveCart(removeFromCart(loadCart(), 'id-gone'))
      return { priceRub: 85, compareAtPriceRub: 100 }
    })
    await refreshCartPrices()
    expect(loadCart()).toEqual([item('offline')])
  })
})
