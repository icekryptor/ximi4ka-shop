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
  'mt-0.5 h-5 w-5 shrink-0 cursor-pointer rounded-[var(--x-radius-tag)] accent-[var(--theme-accent)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--theme-accent)]'
const LABEL_CLASS = 'flex cursor-pointer items-start gap-3 text-[var(--x-ink)]'
const LABEL_TEXT_CLASS = 'font-lj-body text-[length:var(--x-text-small)] leading-[1.3]'
const PRICE_CLASS =
  'whitespace-nowrap font-lj-display font-[700] tracking-[-0.02em] text-[var(--x-ink)]'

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
      className="x-glass x-glass-frost m-0 flex min-w-0 flex-col gap-3 rounded-[var(--x-radius-card)] border border-[var(--x-line)] p-4"
    >
      <legend className="float-left mb-0 w-full p-0 font-lj-display text-xl font-[600] tracking-[-0.02em] text-[var(--x-ink)]">
        Сделать подарком
      </legend>

      {card ? (
        <div className="flex flex-col gap-2">
          <label className={LABEL_CLASS}>
            <input
              type="checkbox"
              checked={cardChecked}
              onChange={(e) => setState({ ...state, card: e.target.checked })}
              className={CHECKBOX_CLASS}
            />
            <span className={LABEL_TEXT_CLASS}>
              Открытка с вашим текстом ·{' '}
              <span className={PRICE_CLASS}>{formatRub(card.priceRub)}</span>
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
                className="w-full resize-y rounded-[var(--x-radius-field)] border border-[var(--x-line)] bg-[var(--x-white)] p-3 font-lj-body text-base text-[var(--x-ink)] hover:border-[var(--x-line-strong)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--theme-accent)]"
              />
              <div
                id={hintId}
                className="flex justify-between gap-3 font-lj-body text-[length:var(--x-text-micro)] text-[var(--x-ink-3)]"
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
        <label className={LABEL_CLASS}>
          <input
            type="checkbox"
            checked={wrapChecked}
            onChange={(e) => setState({ ...state, wrap: e.target.checked })}
            className={CHECKBOX_CLASS}
          />
          <span className={LABEL_TEXT_CLASS}>
            Подарочная упаковка · <span className={PRICE_CLASS}>{formatRub(wrap.priceRub)}</span>
          </span>
        </label>
      ) : null}
    </fieldset>
  )
}
