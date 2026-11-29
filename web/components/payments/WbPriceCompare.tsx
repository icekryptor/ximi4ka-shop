import { formatRub } from '@/lib/stockLabel'
import { WB_PRICES, formatAsOf, wbComparison, type WbPrice } from '@/lib/wbPrices'

interface Props {
  slug: string
  priceRub: number
  /** текущее время — подменяется в тестах */
  now?: Date
  /** таблица цен WB — подменяется в тестах */
  prices?: Readonly<Record<string, WbPrice>>
  className?: string
}

/**
 * Сравнение с Wildberries — компактный чип в одну строку рядом с ценой:
 * «WB ~~3 655 ₽~~ −9%». Полная фраза («на Wildberries …, у нас дешевле на N ₽»)
 * — в подсказке и для скринридера. Нет цены WB, она устарела или у нас не
 * дешевле — ничего не рисует (lib/wbPrices.ts).
 */
export function WbPriceCompare({ slug, priceRub, now, prices = WB_PRICES, className = '' }: Props) {
  const cmp = wbComparison(slug, priceRub, now, prices)
  if (!cmp) return null
  const where = cmp.sumOfParts ? 'на Wildberries по отдельности' : 'на Wildberries'
  return (
    <span
      data-testid="wb-price-compare"
      title={
        cmp.sumOfParts
          ? `Сумма цен входящих наборов на Wildberries при покупке по отдельности, с учётом скидки СПП, по данным на ${formatAsOf(cmp.asOf)}. У нас дешевле на ${formatRub(cmp.savingRub)}`
          : `Цена покупателя на Wildberries с учётом скидки СПП, по данным на ${formatAsOf(cmp.asOf)}. У нас дешевле на ${formatRub(cmp.savingRub)}`
      }
      className={`inline-flex h-7 w-fit shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-[#cb11ab]/25 bg-[#cb11ab]/[0.06] pl-1 pr-2.5 font-ys-text text-[0.8125rem] leading-none text-black/85 ${className}`}
    >
      <span
        aria-hidden="true"
        className="inline-flex h-5 items-center rounded-full bg-[#cb11ab] px-1.5 text-[0.6875rem] font-bold tracking-[0.02em] text-white"
      >
        WB
      </span>
      <span className="sr-only">{where} </span>
      <s className="opacity-70">
        <span className="sr-only">было </span>
        {formatRub(cmp.wbPriceRub)}
      </s>
      <span className="sr-only">, у нас дешевле на {formatRub(cmp.savingRub)}</span>
      <span aria-hidden="true" className="font-bold text-[#cb11ab]">
        −{cmp.savingPct}%
      </span>
    </span>
  )
}
