'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import type { CheckoutAccountOutcome } from '@ximi4ka-shop/shared'
import { takeCheckoutAccountNotice } from '@/lib/checkoutAccountNotice'

// Подсказка после галочки «Создать личный кабинет» в чекауте.
export function CheckoutAccountNotice() {
  const [outcome, setOutcome] = useState<CheckoutAccountOutcome | null>(null)
  // sessionStorage есть только в браузере: читаем после гидратации, как и
  // остальные «клиентские» состояния витрины (checkout/page.tsx — hydrated).
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setOutcome(takeCheckoutAccountNotice())
  }, [])
  if (!outcome) return null
  return (
    <div
      role="status"
      className="mt-8 max-w-[56ch] rounded-2xl border border-[var(--color-lj-rule)] p-4 text-[var(--color-lj-ink)]"
    >
      {outcome === 'created' ? (
        <p className="m-0">
          Личный кабинет создан — заказ уже в нём.{' '}
          <Link href="/account" className="underline underline-offset-4 font-semibold">
            Открыть кабинет
          </Link>
        </p>
      ) : (
        <p className="m-0">
          На эту почту кабинет уже есть.{' '}
          <Link
            href="/account/login?next=/account"
            className="underline underline-offset-4 font-semibold"
          >
            Войдите
          </Link>{' '}
          — заказ появится в нём.
        </p>
      )}
    </div>
  )
}
