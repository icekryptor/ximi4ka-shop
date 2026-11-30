import type { EntityManager } from 'typeorm'
import type { PublicOrderSpin, SpunBy } from '@ximi4ka-shop/shared/types/roulette'
import { AppDataSource } from '../../config/dataSource.js'
import { CdekShipment } from '../../entities/CdekShipment.js'
import { Order } from '../../entities/Order.js'
import { OrderItem } from '../../entities/OrderItem.js'
import { OrderSpin } from '../../entities/OrderSpin.js'
import { SiteSettings } from '../../entities/SiteSettings.js'
import { packOrderItems } from '../cdek/orderInput.js'
import { enqueueCdekShipment } from '../cdek/queue.js'
import { GIFT_THRESHOLD_RUB, giftThresholdBaseRub } from '../gift.js'
import { grantMaterialsForOrder } from '../materials/grants.js'
import { enqueueOrderEvent } from '../notifications/outbox.js'
import { cryptoRng, pickPrize, type Rng } from './pick.js'
import { loadRoulettePools } from './pools.js'

// Право на спин решается в момент оплаты: выключатель рулетки включён, заказ не
// из Яндекса (YCP), за товары после оптовых скидок не меньше порога подарка.
// Выключатель читаем через em — той же транзакцией, что пишет оплату.
// Заказ, уже заведённый в СДЭК (оплата после отмены отправленного заказа), спина
// не получает: посылка оформлена, приз в неё не положить.
async function isEligible(em: EntityManager, order: Order): Promise<boolean> {
  if (order.source === 'ycp') return false
  if (await em.existsBy(CdekShipment, { orderId: order.id })) return false
  const settings = await em.findOneBy(SiteSettings, { id: 'default' })
  if (!settings?.rouletteEnabled) return false
  return (await giftThresholdBaseRub(em, order.id)) >= GIFT_THRESHOLD_RUB
}

// Выдаёт спин оплаченному заказу. Вызывать в транзакции, которая переводит
// заказ в paid, после записи заказа: строка заказа уже заблокирована, спин —
// вторым (порядок блокировок R2). Один спин на заказ — PK order_id и
// ON CONFLICT DO NOTHING: повторная оплата или параллельные вебхук и сверка
// второй строки не создают. Возвращает true, если у заказа после этого есть
// спин в статусе pending: тогда СДЭК и карточку заказа (status:paid) придерживаем
// до спина — их ставит releaseHeldOrder. Уже прокрученный или пропущенный спин —
// false: события ставятся как обычно.
export async function createPendingSpinIfEligible(
  em: EntityManager,
  order: Order,
): Promise<boolean> {
  if (await isEligible(em, order)) {
    await em
      .createQueryBuilder()
      .insert()
      .into(OrderSpin)
      .values({ orderId: order.id, status: 'pending' })
      .orIgnore()
      .execute()
  }
  const spin = await em.findOneBy(OrderSpin, { orderId: order.id })
  return spin?.status === 'pending'
}

// Ставит то, что придержали ради спина: заказ в очередь СДЭК (если флаг включён
// и доставка СДЭК) и событие status:paid — карточку в рабочий чат и строку
// таблицы. Повтор — no-op (уникальные индексы очередей).
export async function releaseHeldOrder(em: EntityManager, order: Order): Promise<void> {
  await enqueueCdekShipment(em, order)
  await enqueueOrderEvent(em, order.id, 'status:paid')
}

// Ждать чужую блокировку заказа или спина не дольше 5 с: одна долгая транзакция
// (админка, сверка) иначе остановила бы весь проход автоспина. Действует до конца
// транзакции; ошибка lock_timeout — обычное падение спина, автоспин повторит.
async function setSpinLockTimeout(em: EntityManager): Promise<void> {
  await em.query(`SET LOCAL lock_timeout = '5s'`)
}

// Запасной выход для спина, который так и не удалось провести (автоспин падает
// дольше ROULETTE_STUCK_FALLBACK_MS): своей транзакцией, блокировки в порядке R2 —
// заказ, потом спин. Спин skipped (spunBy auto), приза нет; оплаченный заказ
// получает придержанные СДЭК и status:paid. Заказ уже не paid (отменён, отправлен) —
// только skipped, как в performSpin. Спин уже не pending — ничего не делаем.
// true — спин пропущен этим вызовом.
export async function skipStuckSpin(orderId: string): Promise<boolean> {
  return AppDataSource.transaction(async (em) => {
    await setSpinLockTimeout(em)
    const order = await em
      .getRepository(Order)
      .findOne({ where: { id: orderId }, lock: { mode: 'pessimistic_write' } })
    if (!order) return false
    const spin = await em
      .getRepository(OrderSpin)
      .findOne({ where: { orderId }, lock: { mode: 'pessimistic_write' } })
    if (spin?.status !== 'pending') return false
    await em.update(OrderSpin, orderId, { status: 'skipped', spunBy: 'auto', spunAt: new Date() })
    if (order.status === 'paid') await releaseHeldOrder(em, order)
    return true
  })
}

// Ответ витрине. У pending и skipped — только статус: лента и приз появляются
// только после спина.
export function toPublicSpin(spin: OrderSpin): PublicOrderSpin {
  if (spin.status !== 'spun' || !spin.reel || spin.winIndex == null) return { status: spin.status }
  return {
    status: 'spun',
    reel: spin.reel,
    winIndex: spin.winIndex,
    prize: spin.reel[spin.winIndex],
    ...(spin.spunBy ? { spunBy: spin.spunBy } : {}),
  }
}

// Крутит рулетку заказа: кнопка покупателя или автоспин. Всё — одной
// транзакцией под блокировками в порядке R2, как у оплаты и админки: сначала
// строка заказа (FOR UPDATE без relations — Postgres не блокирует outer join),
// потом строка спина. Поэтому параллельные вызовы идут по очереди: второй видит
// уже прокрученный спин и отдаёт сохранённый результат, не крутя заново.
// Заказ перестал быть оплаченным (отменён, отправлен), пока спин ждал, — спин
// skipped, СДЭК и карточку не ставим. Пусты все пулы — skipped, заказ уходит
// без приза. Иначе — строка приза за 0 ₽, места СДЭК по всем строкам заказа,
// материалы приза, затем придержанные СДЭК и status:paid.
// Выключатель рулетки здесь не читаем: выданный спин живёт и после выключения.
// null — у заказа нет спина.
export async function performSpin(
  orderId: string,
  spunBy: SpunBy,
  rng: Rng = cryptoRng,
): Promise<PublicOrderSpin | null> {
  return AppDataSource.transaction(async (em) => {
    await setSpinLockTimeout(em)
    const order = await em
      .getRepository(Order)
      .findOne({ where: { id: orderId }, lock: { mode: 'pessimistic_write' } })
    if (!order) return null
    const spin = await em
      .getRepository(OrderSpin)
      .findOne({ where: { orderId }, lock: { mode: 'pessimistic_write' } })
    if (!spin) return null
    if (spin.status !== 'pending') return toPublicSpin(spin)

    const now = new Date()
    if (order.status !== 'paid') {
      await em.update(OrderSpin, orderId, { status: 'skipped', spunBy, spunAt: now })
      return { status: 'skipped' }
    }

    const won = pickPrize(await loadRoulettePools(em), rng)
    if (!won) {
      await em.update(OrderSpin, orderId, { status: 'skipped', spunBy, spunAt: now })
      await releaseHeldOrder(em, order)
      return { status: 'skipped' }
    }

    const { product, tier } = won
    await em.getRepository(OrderItem).insert({
      orderId,
      productId: product.id,
      productSnapshot: {
        name: product.name,
        sku: product.sku,
        priceRub: product.priceRub,
        rouletteTier: tier,
      },
      quantity: 1,
      unitPriceRub: 0,
      lineTotalRub: 0,
      isGift: true,
      giftSource: 'roulette',
    })
    // Места — заново по всем строкам: товары, подарок за порог, добавки и приз.
    // Пишем только адрес доставки, чтобы не затереть остальные колонки заказа.
    const items = await em.getRepository(OrderItem).findBy({ orderId })
    const packages = await packOrderItems(em, items)
    await em.update(Order, orderId, {
      deliveryAddress: { ...order.deliveryAddress, packages },
    })

    const result: Partial<OrderSpin> = {
      status: 'spun',
      tier,
      prizeProductId: product.id,
      reel: won.reel,
      winIndex: won.winIndex,
      spunBy,
      spunAt: now,
    }
    await em.update(OrderSpin, orderId, result)
    Object.assign(spin, result)

    await grantMaterialsForOrder(em, order)
    await releaseHeldOrder(em, order)
    return toPublicSpin(spin)
  })
}
