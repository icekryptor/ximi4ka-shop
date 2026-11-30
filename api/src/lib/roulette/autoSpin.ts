import { ROULETTE_AUTOSPIN_AFTER_MS } from '@ximi4ka-shop/shared/types/roulette'
import { AppDataSource } from '../../config/dataSource.js'
import { OrderSpin } from '../../entities/OrderSpin.js'
import { skipWhileRunning } from '../payments/reconcile.js'
import { performSpin } from './spins.js'

export const ROULETTE_AUTOSPIN_INTERVAL_MS = 60_000

// За один проход берём не больше этого числа спинов; остальные — на следующем (раз в минуту).
const BATCH_LIMIT = 200

// Крутит спины, которые покупатель не нажал за 15 минут: приз и придержанные
// СДЭК и карточка заказа не должны висеть, если человек ушёл со страницы.
// Возраст считается в SQL (created_at — timestamptz). Падение на одном заказе
// пишем в лог и идём дальше. Параллельные процессы и покупатель безопасны:
// performSpin блокирует заказ и спин и идемпотентен.
export async function autoSpinDueOrders(
  spin: typeof performSpin = performSpin,
): Promise<{ spun: number; failed: number }> {
  const due = await AppDataSource.getRepository(OrderSpin)
    .createQueryBuilder('s')
    .select('s.order_id', 'orderId')
    .where(`s.status = 'pending'`)
    .andWhere(`s.created_at <= now() - (:ms::double precision * interval '1 millisecond')`, {
      ms: ROULETTE_AUTOSPIN_AFTER_MS,
    })
    .orderBy('s.created_at', 'ASC')
    .limit(BATCH_LIMIT)
    .getRawMany<{ orderId: string }>()

  let spun = 0
  let failed = 0
  for (const { orderId } of due) {
    try {
      const res = await spin(orderId, 'auto')
      if (res?.status === 'spun') spun++
    } catch (err) {
      failed++
      console.error(`roulette: auto-spin failed for order ${orderId}`, err)
    }
  }
  return { spun, failed }
}

// Свой таймер, не внутри startReconciliationJob: тот не запускается без ключей
// провайдеров оплаты, а автоспин нужен всегда. Прогоны не наслаиваются.
export function startRouletteAutoSpinJob(): NodeJS.Timeout {
  const tick = skipWhileRunning(() =>
    autoSpinDueOrders().catch((err) => {
      console.error('roulette: auto-spin run failed', err)
    }),
  )
  const timer = setInterval(() => void tick(), ROULETTE_AUTOSPIN_INTERVAL_MS)
  timer.unref()
  return timer
}
