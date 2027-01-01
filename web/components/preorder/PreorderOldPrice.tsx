import { activePreorder } from '@ximi4ka-shop/shared/types/restock'

interface Props {
  priceRub: number
  compareAtPriceRub?: number | null
  /** Мелкая карточка реактива: без плашки процента, чтобы ряд не переносился. */
  small?: boolean
  now?: Date
}

// Обычная цена и скидка у цены предзаказа в карточках каталога. Вне предзаказа
// карточки зачёркнутых цен не показывают (решение владельца).
export function PreorderOldPrice({ priceRub, compareAtPriceRub, small = false, now }: Props) {
  if (!activePreorder(now) || compareAtPriceRub == null || compareAtPriceRub <= priceRub)
    return null
  // Процент — из самих цен: страница из кэша не покажет новый процент у старой цены.
  const percent = Math.round((1 - priceRub / compareAtPriceRub) * 100)
  return (
    <span data-testid="preorder-old-price" className="inline-flex items-center gap-2">
      <s
        className={`font-lj-mono whitespace-nowrap opacity-60 ${small ? 'text-xs' : 'text-sm'}`}
        aria-label={`Обычная цена ${compareAtPriceRub} ₽`}
      >
        {compareAtPriceRub.toLocaleString('ru-RU').replace(/,/g, ' ')}
      </s>
      {!small && (
        <span className="rounded-full bg-[var(--color-lj-brand)] px-2 py-0.5 font-lj-mazzard text-sm font-bold whitespace-nowrap text-white">
          −{percent}%
        </span>
      )}
    </span>
  )
}
