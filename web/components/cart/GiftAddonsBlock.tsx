'use client'

import { useId } from 'react'
import {
  GIFT_CARD_SLUG,
  GIFT_MESSAGE_MAX,
  GIFT_WRAP_SLUG,
} from '@ximi4ka-shop/shared/types/giftAddons'
import { useAvailableGiftAddons, useGiftAddons } from '@/lib/giftAddons'
import { formatRub } from '@/lib/stockLabel'

const CHECKBOX_CLASS =
  'mt-0.5 h-5 w-5 shrink-0 cursor-pointer accent-[var(--color-lj-brand-deep)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-lj-brand-deep)]'

/**
 * «Сделать подарком»: открытка с текстом и подарочная упаковка. Нет добавок в
 * api (владелец снял с публикации) — блока нет. Итог корзины прибавляет их цены
 * отдельно (useSelectedGiftAddons), чтобы порог подарка и доставки шёл по товарам.
 */
export function GiftAddonsBlock() {
  const available = useAvailableGiftAddons()
  const [state, setState] = useGiftAddons()
  const messageId = useId()
  const hintId = useId()

  const card = available?.find((a) => a.slug === GIFT_CARD_SLUG)
  const wrap = available?.find((a) => a.slug === GIFT_WRAP_SLUG)
  if (!card && !wrap) return null

  const cardChecked = Boolean(card) && state.card
  const wrapChecked = Boolean(wrap) && state.wrap
  const length = Array.from(state.message).length

  return (
    <fieldset
      data-testid="gift-addons"
      className="m-0 border border-[var(--color-lj-rule)] p-4 flex flex-col gap-3 min-w-0"
    >
      <legend className="px-2 font-lj-mazzard font-[700] text-xl tracking-[-0.02em] text-[var(--color-lj-ink)]">
        Сделать подарком
      </legend>

      {card ? (
        <div className="flex flex-col gap-2">
          <label className="flex cursor-pointer items-start gap-3 text-[var(--color-lj-ink)]">
            <input
              type="checkbox"
              checked={cardChecked}
              onChange={(e) => setState({ ...state, card: e.target.checked })}
              className={CHECKBOX_CLASS}
            />
            <span className="font-lj-mazzard text-[0.9375rem] leading-[1.25]">
              Открытка с вашим текстом ·{' '}
              <span className="whitespace-nowrap font-[700]">{formatRub(card.priceRub)}</span>
            </span>
          </label>
          {cardChecked ? (
            <div className="flex flex-col gap-1 pl-8">
              <label htmlFor={messageId} className="sr-only">
                Текст открытки
              </label>
              <textarea
                id={messageId}
                value={state.message}
                maxLength={GIFT_MESSAGE_MAX}
                rows={3}
                aria-describedby={hintId}
                onChange={(e) => setState({ ...state, message: e.target.value })}
                className="w-full resize-y border border-[var(--color-lj-rule)] bg-[var(--color-lj-bone)] p-3 font-lj-mazzard text-base text-[var(--color-lj-ink)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-lj-brand-deep)]"
              />
              <div
                id={hintId}
                className="flex justify-between gap-3 font-lj-mono text-[length:var(--text-lj-mono-xs)] tracking-[0.02em] text-[var(--color-lj-ink)] opacity-70"
              >
                <span>Напечатаем и вложим в посылку. Можно оставить пустым</span>
                <span className="shrink-0">
                  {length}/{GIFT_MESSAGE_MAX}
                </span>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}

      {wrap ? (
        <label className="flex cursor-pointer items-start gap-3 text-[var(--color-lj-ink)]">
          <input
            type="checkbox"
            checked={wrapChecked}
            onChange={(e) => setState({ ...state, wrap: e.target.checked })}
            className={CHECKBOX_CLASS}
          />
          <span className="font-lj-mazzard text-[0.9375rem] leading-[1.25]">
            Подарочная упаковка ·{' '}
            <span className="whitespace-nowrap font-[700]">{formatRub(wrap.priceRub)}</span>
          </span>
        </label>
      ) : null}
    </fieldset>
  )
}
