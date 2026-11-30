import {
  ROULETTE_AUTOSPIN_AFTER_MS,
  ROULETTE_STUCK_FALLBACK_MS,
} from '@ximi4ka-shop/shared/types/roulette'
import { AppDataSource } from '../../config/dataSource.js'
import { OrderSpin } from '../../entities/OrderSpin.js'
import { enqueueOrderEvent } from '../notifications/outbox.js'
import { skipWhileRunning } from '../payments/reconcile.js'
import { performSpin, skipStuckSpin } from './spins.js'

export const ROULETTE_AUTOSPIN_INTERVAL_MS = 60_000

// За один проход берём не больше этого числа спинов; остальные — на следующем (раз в минуту).
const BATCH_LIMIT = 200

// Крутит спины, которые покупатель не нажал за 15 минут: приз и придержанные
// СДЭК и карточка заказа не должны висеть, если человек ушёл со страницы.
// Возраст считается в SQL (created_at — timestamptz). Падение на одном заказе
// пишем в лог и идём дальше. Параллельные процессы и покупатель безопасны:
// performSpin блокирует заказ и спин и идемпотентен.
// Спин, который падает, не должен держать оплаченный заказ вечно: при первом
// падении — сигнал менеджеру (roulette:stuck, один на заказ — уникальный индекс
// очереди), а если спину больше ROULETTE_STUCK_FALLBACK_MS и он снова падает —
// skipStuckSpin: спин skipped, заказ уходит в СДЭК и в чат без приза. Так
// «ядовитая» строка уходит из pending и не занимает место в партии.
export async function autoSpinDueOrders(
  spin: typeof performSpin = performSpin,
): Promise<{ spun: number; failed: number }> {
  const due = await AppDataSource.getRepository(OrderSpin)
    .createQueryBuilder('s')
    .select('s.order_id', 'orderId')
    .addSelect(
      `s.created_at <= now() - (:stuckMs::double precision * interval '1 millisecond')`,
      'stuck',
    )
    .where(`s.status = 'pending'`)
    .andWhere(`s.created_at <= now() - (:ms::double precision * interval '1 millisecond')`, {
      ms: ROULETTE_AUTOSPIN_AFTER_MS,
    })
    .setParameter('stuckMs', ROULETTE_STUCK_FALLBACK_MS)
    .orderBy('s.created_at', 'ASC')
    .limit(BATCH_LIMIT)
    .getRawMany<{ orderId: string; stuck: boolean }>()

  let spun = 0
  let failed = 0
  for (const { orderId, stuck } of due) {
    try {
      const res = await spin(orderId, 'auto')
      if (res?.status === 'spun') spun++
    } catch (err) {
      failed++
      console.error(`roulette: auto-spin failed for order ${orderId}`, err)
      await alertStuck(orderId)
      if (stuck) await releaseStuck(orderId)
    }
  }
  return { spun, failed }
}

async function alertStuck(orderId: string): Promise<void> {
  try {
    await AppDataSource.transaction((em) => enqueueOrderEvent(em, orderId, 'roulette:stuck'))
  } catch (err) {
    console.error(`roulette: stuck alert failed for order ${orderId}`, err)
  }
}

async function releaseStuck(orderId: string): Promise<void> {
  try {
    if (await skipStuckSpin(orderId)) {
      console.error(`roulette: order ${orderId} released without a prize after failed spins`)
    }
  } catch (err) {
    console.error(`roulette: stuck fallback failed for order ${orderId}`, err)
  }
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
