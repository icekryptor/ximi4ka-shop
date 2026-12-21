'use client'

import { etaDayLabel, etaRangeLabel, useDeliveryEta } from '@/lib/deliveryEta'
import { delayDates } from '@ximi4ka-shop/shared/types/restock'
import { formatDeliveryDates } from '@/lib/shipping'
import { ETA_CHIP_RESERVE, EtaChip, etaChipTitle } from './DeliveryEtaChip'

interface Period {
  periodMin: number | null
  periodMax: number | null
}

// Даты выбранного способа — та же формула, что в подписи способа доставки.
function periodLabel(period: Period | null): string | null {
  return period ? formatDeliveryDates(period.periodMin, period.periodMax, new Date()) : null
}

// Чип срока в сводке заказа на чекауте. Способ доставки рассчитан — показываем
// его даты (у курьера и пункта они разные). Пока цены нет — срок до пункта в
// выбранном городе; город не выбран — самый ранний срок, как на витрине.
// Город здесь не спрашиваем: он выбирается в блоке доставки слева.
// delayDays — в корзине товар, который ещё не поступил: срок до пункта сдвигаем.
// Срок выбранного способа (period) сервер уже сдвинул сам.
export function CheckoutEtaChip({
  period,
  delayDays = 0,
}: {
  period: Period | null
  delayDays?: number
}) {
  const { city, eta: baseEta } = useDeliveryEta()
  const eta = baseEta ? delayDates(baseEta, delayDays) : baseEta
  const chosen = periodLabel(period)
  const label =
    chosen ?? (eta ? (city ? etaRangeLabel(eta) : etaDayLabel(eta.dateMin, eta.today)) : undefined)

  if (label === undefined) {
    return (
      <div
        data-testid="delivery-eta"
        data-state={eta === null ? 'none' : 'loading'}
        className={ETA_CHIP_RESERVE}
      />
    )
  }
  return (
    <div data-testid="delivery-eta" data-state="ready" className={`flex ${ETA_CHIP_RESERVE}`}>
      <EtaChip
        label={label}
        title={chosen ? 'Срок доставки выбранным способом' : etaChipTitle(city?.name)}
      />
    </div>
  )
}
