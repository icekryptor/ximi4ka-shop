import { Router } from 'express'
import { In, IsNull } from 'typeorm'
import { GIFT_ADDON_SLUGS, type GiftAddon } from '@ximi4ka-shop/shared/types/giftAddons'
import { AppDataSource } from '../../config/dataSource.js'
import { Product } from '../../entities/Product.js'

export const publicGiftAddonsRouter: Router = Router()

// Добавки к заказу (открытка, подарочная упаковка) для корзины: опубликованные,
// не удалённые, в наличии, с флагом isAddon и слагом из белого списка — в
// порядке GIFT_ADDON_SLUGS.
publicGiftAddonsRouter.get('/', async (_req, res, next) => {
  try {
    const products = await AppDataSource.getRepository(Product).find({
      where: {
        slug: In([...GIFT_ADDON_SLUGS]),
        isAddon: true,
        isPublished: true,
        stockStatus: 'in_stock',
        deletedAt: IsNull(),
      },
    })
    const data: GiftAddon[] = GIFT_ADDON_SLUGS.flatMap((slug) => {
      const p = products.find((x) => x.slug === slug)
      return p ? [{ id: p.id, slug: p.slug, name: p.name, priceRub: p.priceRub }] : []
    })
    res.json({ data })
  } catch (err) {
    next(err)
  }
})
