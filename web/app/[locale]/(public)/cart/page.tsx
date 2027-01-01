'use client'

import { PreorderNote } from '@/components/preorder/PreorderNote'
import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useCart } from '@/lib/cart'
import { QuantityStepperLJ } from '@/components/product/QuantityStepperLJ'
import { formatRub } from '@/lib/stockLabel'
import { pluralizeRu } from '@/lib/i18n'
import { CartSummaryWithCashback } from '@/components/cart/CartSummaryWithCashback'
import { CartGifts } from '@/components/cart/CartGifts'
import { DeliveryEtaChip } from '@/components/delivery/DeliveryEtaChip'
import { activePreorder, restockDelayDays } from '@ximi4ka-shop/shared/types/restock'
import { SplitInstallmentLineAuto } from '@/components/payments/SplitInstallmentLineAuto'

export default function CartPage() {
  const { items, setQty, remove, totals, itemCount } = useCart()
  const [hydrated, setHydrated] = useState(false)
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => setHydrated(true), [])

  const itemTypeCount = items.length

  return (
    <section className="px-6 py-16 min-h-[80vh]">
      <div className="max-w-[var(--max-lj-narrow)] mx-auto">
        {hydrated && itemTypeCount > 0 ? (
          <p className="font-lj-mono text-[length:var(--text-lj-mono-sm)] uppercase tracking-[0.08em] mb-6 opacity-70">
            КОРЗИНА · {itemTypeCount} {pluralizeRu(itemTypeCount, ['НАБОР', 'НАБОРА', 'НАБОРОВ'])}
          </p>
        ) : (
          <p className="font-lj-mono text-[length:var(--text-lj-mono-sm)] uppercase tracking-[0.08em] mb-6 opacity-70">
            КОРЗИНА
          </p>
        )}

        <h1 className="font-lj-display text-[clamp(2.5rem,5vw,4rem)] leading-[0.95] tracking-[-0.045em] mb-12 text-[var(--color-lj-ink)] font-bold">
          Корзина
        </h1>

        {!hydrated ? (
          <div className="min-h-[40vh]" />
        ) : itemTypeCount === 0 ? (
          <div className="flex flex-col items-start gap-6">
            <p className="text-xl text-[var(--color-lj-ink)] opacity-70">Корзина пуста</p>
            <Link
              href="/categories"
              className="inline-flex items-center gap-3 px-7 py-4 font-lj-mono text-[0.8125rem] font-medium uppercase tracking-[0.08em] rounded-full lj-cta-bright x-btn"
            >
              Открыть каталог →
            </Link>
          </div>
        ) : (
          <>
            <ul className="list-none p-0 m-0 flex flex-col gap-0 mb-12">
              {items.map((item) => (
                <li
                  key={item.productId}
                  data-testid={`cart-page-item-${item.productId}`}
                  // Мобайл: название и цена за штуку — каждое на всю ширину, под ними
                  // степпер, сумма и крестик. С sm — название и цена слева, управление
                  // справа по центру обеих строк.
                  className="grid grid-cols-[auto_1fr_auto] gap-x-4 gap-y-2 py-6 border-b border-[var(--color-lj-rule)] items-center sm:grid-cols-[1fr_auto_auto_auto] sm:gap-x-6"
                >
                  <Link
                    href={`/product/${item.slug}`}
                    className="col-span-3 min-w-0 font-lj-display text-xl tracking-[-0.025em] text-[var(--color-lj-ink)] hover:text-[var(--color-lj-brand-deep)] font-semibold sm:col-span-1 sm:col-start-1 sm:row-start-1 sm:truncate"
                  >
                    {item.name}
                  </Link>
                  <p className="col-span-3 font-lj-mono text-[length:var(--text-lj-mono-xs)] uppercase tracking-[0.06em] opacity-60 sm:col-span-1 sm:col-start-1 sm:row-start-2">
                    {formatRub(item.priceRub)} за шт.
                  </p>
                  <div className="mt-2 sm:mt-0 sm:col-start-2 sm:row-start-1 sm:row-span-2">
                    <QuantityStepperLJ
                      value={item.quantity}
                      onChange={(qty) => setQty(item.productId, qty)}
                    />
                  </div>
                  <span className="mt-2 font-lj-display text-2xl tracking-[-0.04em] text-right whitespace-nowrap text-[var(--color-lj-ink)] font-semibold sm:mt-0 sm:min-w-[7rem] sm:col-start-3 sm:row-start-1 sm:row-span-2">
                    {formatRub(item.priceRub * item.quantity)}
                  </span>
                  <button
                    type="button"
                    onClick={() => remove(item.productId)}
                    aria-label={`Удалить ${item.name}`}
                    className="mt-2 font-lj-mono text-[var(--color-lj-ink)] opacity-60 hover:opacity-100 hover:text-[var(--color-stock-danger)] text-2xl leading-none px-2 sm:mt-0 sm:col-start-4 sm:row-start-1 sm:row-span-2"
                  >
                    ×
                  </button>
                </li>
              ))}
            </ul>

            <div className="mb-8 flex flex-col gap-8 empty:hidden">
              <CartGifts totalRub={totals.totalRub} />
            </div>

            <div className="flex flex-col gap-3 mb-8 max-w-md ml-auto">
              <CartSummaryWithCashback totals={totals} itemCount={itemCount} />
              {/* Цена доставки зависит от города и пункта — её считает чекаут. */}
              <div className="flex justify-between font-lj-mono text-[length:var(--text-lj-mono-sm)] uppercase tracking-[0.06em] opacity-70">
                <span>Доставка</span>
                <span>при оформлении</span>
              </div>
              <div className="flex justify-between border-t border-[var(--color-lj-rule)] pt-4 font-lj-display text-2xl tracking-[-0.04em] text-[var(--color-lj-ink)] font-semibold">
                <span>Итого</span>
                <span data-testid="cart-total">{formatRub(totals.totalRub)}</span>
              </div>
              <SplitInstallmentLineAuto priceRub={totals.totalRub} />
              <PreorderNote />
              <DeliveryEtaChip caption delayDays={restockDelayDays(items.map((i) => i.slug))} />
            </div>

            <div className="flex justify-end">
              <Link
                href="/checkout"
                className="inline-flex items-center gap-3 px-8 py-4 font-lj-mono text-[0.8125rem] font-medium uppercase tracking-[0.08em] rounded-full lj-cta-bright x-btn"
              >
                {activePreorder() ? 'Оформить предзаказ →' : 'Оформить заказ →'}
              </Link>
            </div>
          </>
        )}
      </div>
    </section>
  )
}
