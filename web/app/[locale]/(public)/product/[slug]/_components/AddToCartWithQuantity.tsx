'use client'

import { useState } from 'react'
import type { Product } from '@ximi4ka-shop/shared'
import { useCartActions } from '@/lib/cart'
import { AddToCartBurst } from '@/components/AddToCartBurst'
import { QuantityStepperLJ } from '@/components/product/QuantityStepperLJ'

interface Props {
  product: Pick<Product, 'id' | 'slug' | 'name' | 'priceRub' | 'stockStatus' | 'images'> &
    Partial<Pick<Product, 'compareAtPriceRub' | 'categorySlugs'>>
}

/**
 * v3 add-to-cart row. Combines the lab-journal QuantityStepperLJ and the
 * Figma Button Primary/L («В корзину →», градиент, скругление 4px) so the user-selected quantity flows through to
 * the cart in a single click. Carries a `data-add-to-cart-row` sentinel
 * attribute used by `<MobileBuyBar>` (via `MobileBuyBarMount`) to decide
 * when to slide its sticky bar into view.
 *
 * При добавлении запускается CSS-«реакция» (AddToCartBurst) и озвучивается
 * aria-live-статус «Товар добавлен».
 */
export function AddToCartWithQuantity({ product }: Props) {
  const [quantity, setQuantity] = useState(1)
  const [confirmed, setConfirmed] = useState(false)
  const [burstKey, setBurstKey] = useState(0)
  const { add } = useCartActions()
  const isOutOfStock = product.stockStatus === 'out_of_stock'

  const handleAdd = () => {
    if (isOutOfStock) return
    add(
      {
        productId: product.id,
        slug: product.slug,
        name: product.name,
        priceRub: product.priceRub,
        compareAtPriceRub: product.compareAtPriceRub ?? undefined,
        image: product.images[0]?.url,
        // Категории — для процентной оптовой скидки в превью корзины.
        ...(product.categorySlugs ? { categories: product.categorySlugs } : {}),
      },
      quantity,
    )
    setBurstKey((k) => k + 1)
    setConfirmed(true)
    window.setTimeout(() => setConfirmed(false), 2000)
  }

  return (
    <div data-add-to-cart-row className="relative flex flex-wrap items-center gap-4">
      <QuantityStepperLJ value={quantity} onChange={setQuantity} />
      <span className="relative inline-flex">
        <button
          type="button"
          onClick={handleAdd}
          disabled={isOutOfStock}
          className="lj-btn x-btn lj-btn-primary rounded-[4px] px-7 py-4"
        >
          {isOutOfStock ? 'Нет в наличии' : 'В корзину →'}
        </button>
        <AddToCartBurst burstKey={burstKey} />
      </span>
      {/* Постоянно смонтированный live-регион: скринридер озвучивает
          добавление даже когда визуальный текст скрыт/появляется.
          Абсолютно под рядом — не сдвигает кнопки при появлении. */}
      <span
        role="status"
        aria-live="polite"
        className="absolute right-0 top-full mt-2 whitespace-nowrap font-lj-mono text-[length:var(--text-lj-mono-xs)] uppercase tracking-[0.06em] text-[var(--color-stock-success)]"
      >
        {confirmed ? 'Товар добавлен ✓' : ''}
      </span>
    </div>
  )
}
