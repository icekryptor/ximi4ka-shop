'use client'

import { useEffect, useId, type ReactNode } from 'react'
import { Check } from 'lucide-react'
import { GiftBanner } from '@/components/cart/GiftBanner'
import { RoulettePrizeRow, TIER_DOT, useCartPrize } from '@/components/cart/RoulettePrizeRow'
import { saveGiftChoice, useGiftMode, type GiftMode } from '@/lib/gift'
import { GIFT_THRESHOLD_RUB } from '@/lib/giftThreshold'
import { formatRub } from '@/lib/stockLabel'

/** «9 декабря» — до какого дня действует приз; битая дата — пусто. */
function prizeUntil(expiresAt: string): string {
  const ms = Date.parse(expiresAt)
  if (Number.isNaN(ms)) return ''
  return new Date(ms).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' })
}

const OPTION_CLASS =
  'relative flex min-w-0 cursor-pointer flex-col gap-0.5 rounded-[var(--x-radius-field)] border-2 border-[var(--x-line)] bg-[var(--x-paper-2)] px-3 py-2.5 text-left transition-colors duration-[var(--x-dur-fast)] hover:border-[var(--x-ink-3)] data-[checked]:border-[var(--theme-accent)] data-[checked]:bg-[var(--x-white)] has-[input:focus-visible]:outline-2 has-[input:focus-visible]:outline-offset-2 has-[input:focus-visible]:outline-[var(--theme-accent)]'

/**
 * Подарки корзины. К заказу — что-то одно: приз рулетки или реактив на выбор. Пока приз
 * не готов к заказу (нет спина, не вошёл, мало в корзине), всё как раньше: плашка реактива
 * и строка приза. Когда готов — выбор из двух, по умолчанию приз; реактив приз не тратит.
 * Сервер держит то же правило (giftChoice в чекауте).
 */
export function CartGifts({ totalRub }: { totalRub: number }) {
  const { spin, state } = useCartPrize(totalRub, true)
  const [mode, setMode] = useGiftMode()
  const groupName = useId()
  const prizeTaken = !!spin && state.kind === 'ready' && mode === 'roulette'

  // Приз выбран — реактив в заказ не идёт: чекаут шлёт только сохранённый выбор реактива.
  useEffect(() => {
    if (prizeTaken) saveGiftChoice(null)
  }, [prizeTaken])

  if (!spin || state.kind !== 'ready') {
    return (
      <>
        <GiftBanner totalRub={totalRub} />
        <RoulettePrizeRow totalRub={totalRub} />
      </>
    )
  }

  const until = prizeUntil(spin.expiresAt)
  const option = (value: GiftMode, title: string, note: ReactNode) => {
    const checked = mode === value
    return (
      <label data-option={value} data-checked={checked || undefined} className={OPTION_CLASS}>
        <input
          type="radio"
          name={groupName}
          value={value}
          checked={checked}
          onChange={() => setMode(value)}
          className="sr-only"
        />
        <span className="pr-6 font-display text-[length:var(--x-text-small)] font-semibold tracking-[var(--x-tracking-display)]">
          {title}
        </span>
        <span className="min-w-0 text-[length:var(--x-text-micro)] leading-snug text-[var(--x-ink-2)]">
          {note}
        </span>
        {checked && (
          <span
            aria-hidden="true"
            className="absolute top-2 right-2 grid size-5 place-items-center rounded-[var(--x-radius-pill)] bg-[var(--theme-accent)] text-[var(--theme-on-accent)]"
          >
            <Check className="size-3.5" strokeWidth={3} />
          </span>
        )}
      </label>
    )
  }

  return (
    <>
      <fieldset
        data-testid="gift-or-prize"
        data-mode={mode}
        className="m-0 w-full min-w-0 max-w-[34rem] rounded-[var(--x-radius-card)] border-0 bg-[var(--x-white)] p-3 font-sans text-[var(--x-ink)]"
      >
        <legend className="float-left mb-2 w-full p-0 font-display text-[length:var(--x-text-small)] font-semibold tracking-[var(--x-tracking-display)]">
          Один подарок к заказу — на выбор
        </legend>
        <div
          role="radiogroup"
          aria-label="Подарок к заказу"
          className="clear-both grid grid-cols-2 gap-2"
        >
          {option(
            'roulette',
            '🎰 Приз рулетки',
            <>
              <span
                aria-hidden="true"
                data-tier-dot={spin.prize.tier}
                className={`mr-1.5 inline-block h-2 w-2 rounded-full align-middle ${TIER_DOT[spin.prize.tier]}`}
              />
              {spin.prize.name}
            </>,
          )}
          {option('gift', '🎁 Реактив', 'Один из реактивов на выбор')}
        </div>
        {mode === 'gift' && (
          <p
            data-testid="prize-kept-hint"
            className="m-0 mt-2 text-[length:var(--x-text-micro)] leading-snug text-[var(--x-ink-3)]"
          >
            Приз рулетки не сгорит{until ? ` до ${until}` : ''}: заберёте его со следующим заказом
            от {formatRub(GIFT_THRESHOLD_RUB)}.
          </p>
        )}
      </fieldset>
      {mode === 'gift' && <GiftBanner totalRub={totalRub} />}
    </>
  )
}
