'use client'

import { useCallback, useEffect, useId, useState } from 'react'
import type { AccountReviewBonus, PublicReviewBonus } from '@ximi4ka-shop/shared/types/coins'
import { ApiError } from '@/lib/api'
import { getReviewBonus, submitReviewBonus } from '@/lib/accountApi'
import { Button } from '@/components/ui'
import { ERROR_CLASS } from '@/components/checkout/fieldStyles'

const CARD_CLASS =
  'flex flex-col gap-4 rounded-2xl border border-[var(--color-lj-rule)] bg-white px-5 py-4'
const LINK_BUTTON_CLASS =
  'inline-flex items-center justify-center rounded-full bg-[var(--color-brand)] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[var(--color-brand-dark)]'
const INPUT_CLASS =
  'w-full rounded-[0.75rem] border border-[var(--color-lj-rule)] bg-white px-4 py-2.5 text-base text-[var(--color-lj-ink)]'

function submitErrorText(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.code === 'no_paid_order') return 'Бонус доступен после первого оплаченного заказа.'
    if (err.code === 'review_bonus_disabled') return 'Бонус за отзыв сейчас недоступен.'
    if (err.code === 'rate_limited' || err.status === 429)
      return 'Слишком много попыток. Попробуйте через минуту.'
    if (err.status === 400) return 'Проверьте, что вы указали: от 2 до 300 символов.'
  }
  return 'Не удалось отправить. Попробуйте ещё раз.'
}

interface Props {
  bonus: PublicReviewBonus
}

// Карточка «бонус за отзыв в Яндексе»: покупатель открывает Яндекс, оставляет отзыв,
// затем указывает имя или ссылку — админ проверяет заявку и начисляет химикоины.
export function ReviewBonusCard({ bonus }: Props) {
  const inputId = useId()
  const [data, setData] = useState<AccountReviewBonus | null>(null)
  const [loadError, setLoadError] = useState<'disabled' | 'failed' | null>(null)
  const [editing, setEditing] = useState(false)
  const [proof, setProof] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoadError(null)
    try {
      const next = await getReviewBonus()
      setData(next)
      setProof(next.proof ?? '')
    } catch (e) {
      setLoadError(
        e instanceof ApiError && e.status === 404 && e.code === 'review_bonus_disabled'
          ? 'disabled'
          : 'failed',
      )
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    queueMicrotask(() => {
      if (!cancelled) void load()
    })
    return () => {
      cancelled = true
    }
  }, [load])

  const heading = (
    <h2
      id="account-review-bonus-heading"
      className="m-0 font-lj-display text-2xl tracking-[-0.03em] text-[var(--color-lj-ink)] font-semibold"
    >
      {data?.coins ?? bonus.coins} химикоинов за отзыв в Яндексе
    </h2>
  )

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (submitting || proof.trim().length < 2) return
    setSubmitting(true)
    setSubmitError(null)
    try {
      const next = await submitReviewBonus(proof.trim())
      setData(next)
      setProof(next.proof ?? proof)
      setEditing(false)
    } catch (err) {
      if (err instanceof ApiError && (err.code === 'already_approved' || err.status === 409)) {
        // Уже подтверждено: перечитываем состояние, карточка переключится на «Спасибо».
        await load()
      } else {
        setSubmitError(submitErrorText(err))
      }
    } finally {
      setSubmitting(false)
    }
  }

  if (data === null) {
    if (loadError === 'disabled') {
      return (
        <section aria-labelledby="account-review-bonus-heading" className={CARD_CLASS}>
          {heading}
          <p className="m-0 text-sm opacity-70">Бонус за отзыв сейчас недоступен.</p>
        </section>
      )
    }
    if (loadError === 'failed') {
      return (
        <section aria-labelledby="account-review-bonus-heading" className={CARD_CLASS}>
          {heading}
          <p role="alert" className={ERROR_CLASS}>
            Не удалось загрузить
          </p>
          <div>
            <Button type="button" variant="secondary" onClick={() => void load()}>
              Повторить
            </Button>
          </div>
        </section>
      )
    }
    return (
      <div
        data-testid="review-bonus-skeleton"
        aria-hidden="true"
        className={`${CARD_CLASS} min-h-[8rem] animate-pulse bg-white/60`}
      />
    )
  }

  const form = (
    <form onSubmit={submit} className="flex flex-col gap-3">
      <div className="flex flex-col gap-1.5">
        <label htmlFor={inputId} className="text-sm text-[var(--color-lj-ink)]">
          Имя, под которым вы оставили отзыв, или ссылка на него
        </label>
        <input
          id={inputId}
          type="text"
          value={proof}
          maxLength={300}
          onChange={(e) => setProof(e.target.value)}
          className={INPUT_CLASS}
        />
      </div>
      {submitError && (
        <p role="alert" className={ERROR_CLASS}>
          {submitError}
        </p>
      )}
      <div>
        <Button type="submit" disabled={submitting || proof.trim().length < 2}>
          Отправить на проверку
        </Button>
      </div>
    </form>
  )

  let body: React.ReactNode
  if (data.status === 'approved') {
    body = <p className="m-0">Спасибо за отзыв! {data.coins} химикоинов начислены.</p>
  } else if (data.status === 'pending') {
    body = (
      <>
        <p className="m-0 text-sm">
          Проверяем отзыв. Яндекс публикует отзывы после модерации, обычно это несколько дней.
        </p>
        <p className="m-0 text-sm opacity-70">Вы указали: {data.proof}</p>
        {editing ? (
          form
        ) : (
          <div>
            <button
              type="button"
              onClick={() => setEditing(true)}
              className="cursor-pointer border-0 bg-transparent p-0 text-sm text-[var(--color-brand)] underline underline-offset-4 hover:text-[var(--color-brand-dark)]"
            >
              Поправить
            </button>
          </div>
        )}
      </>
    )
  } else if (!data.eligible) {
    body = (
      <p className="m-0 text-sm opacity-70">Станет доступно после первого оплаченного заказа.</p>
    )
  } else {
    body = (
      <>
        {data.status === 'rejected' && (
          <div className="flex flex-col gap-1">
            <p className="m-0 text-sm font-semibold">Не нашли отзыв.</p>
            {data.rejectReason && <p className="m-0 text-sm opacity-70">{data.rejectReason}</p>}
          </div>
        )}
        <p className="m-0 text-sm leading-[1.5]">
          Расскажите честно, как вам наборы, — подойдёт любой отзыв. После проверки начислим{' '}
          {data.coins} химикоинов.
        </p>
        <div>
          <a
            href={bonus.yandexUrl}
            target="_blank"
            rel="noopener noreferrer"
            className={LINK_BUTTON_CLASS}
          >
            Написать отзыв в Яндексе
          </a>
        </div>
        {form}
      </>
    )
  }

  return (
    <section aria-labelledby="account-review-bonus-heading" className={CARD_CLASS}>
      {heading}
      {body}
    </section>
  )
}
