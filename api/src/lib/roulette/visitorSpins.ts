import type { Request } from 'express'
import type { EntityManager } from 'typeorm'
import {
  ROULETTE_IP_DAILY_LIMIT,
  ROULETTE_PRIZE_TTL_DAYS,
  type RouletteReelCard,
  type RouletteSpinView,
} from '@ximi4ka-shop/shared/types/roulette'
import { AppDataSource } from '../../config/dataSource.js'
import { Product } from '../../entities/Product.js'
import { RouletteSpin } from '../../entities/RouletteSpin.js'
import { cryptoRng, pickPrize, type Rng } from './pick.js'
import { loadRoulettePools } from './pools.js'
import { readVisitorTokenHash } from './visitor.js'

// Спин посетителя (версия 2): один на браузер (cookie), один на аккаунт, не больше
// ROULETTE_IP_DAILY_LIMIT новых за скользящие сутки с одного IP. Приз живёт
// ROULETTE_PRIZE_TTL_DAYS дней; срок считает база (timestamptz).

/** Кто спрашивает: хеш cookie браузера и вошедший покупатель — оба могут отсутствовать. */
export interface Viewer {
  tokenHash: string | null
  customerId: string | null
}

export type SpinForVisitorResult =
  | { kind: 'ok'; spin: RouletteSpin }
  | { kind: 'ip_limit' }
  | { kind: 'empty_pools' }
  /** спин этой cookie привязан к другому аккаунту */
  | { kind: 'browser_used' }

const spinsOf = (em: EntityManager) => em.getRepository(RouletteSpin)

/**
 * Замок аккаунта до конца транзакции: все, кто пишет customer_id спину (спин вошедшего,
 * привязка при входе), идут по очереди — второй видит спин первого, уникальный индекс
 * аккаунта не срабатывает. Порядок замков: аккаунт, затем IP.
 */
export async function lockRouletteCustomer(em: EntityManager, customerId: string): Promise<void> {
  await em.query(`SELECT pg_advisory_xact_lock(hashtext('roulette-customer:' || $1))`, [customerId])
}

/**
 * Уже существующий спин для спрашивающего: спин аккаунта; иначе спин cookie —
 * вошедшему он привязывается, если без аккаунта и не истёк, и запрещён, если чужой.
 * Истёкший анонимный спин вошедшему возвращается непривязанным (браузер своё открутил).
 * null — спина нет, можно крутить.
 */
async function existingSpin(
  em: EntityManager,
  viewer: Viewer & { tokenHash: string },
): Promise<SpinForVisitorResult | null> {
  if (viewer.customerId) {
    const own = await spinsOf(em).findOneBy({ customerId: viewer.customerId })
    if (own) return { kind: 'ok', spin: own }
  }
  const browser = await spinsOf(em).findOneBy({ visitorTokenHash: viewer.tokenHash })
  if (!browser) return null
  if (!viewer.customerId || browser.customerId === viewer.customerId) {
    return { kind: 'ok', spin: browser }
  }
  if (browser.customerId) return { kind: 'browser_used' }
  const attached = await attachVisitorSpin(em, viewer.tokenHash, viewer.customerId)
  if (attached) return { kind: 'ok', spin: attached }
  // Не привязался: истёк — или, пока привязывали, ушёл другому аккаунту.
  const fresh = (await spinsOf(em).findOneBy({ visitorTokenHash: viewer.tokenHash })) ?? browser
  return fresh.customerId ? { kind: 'browser_used' } : { kind: 'ok', spin: fresh }
}

/**
 * Спин по кнопке «Крутить». Одна транзакция; повтор и параллельный запрос той же
 * cookie (или того же аккаунта) получают тот же спин. Пулы пусты — empty_pools,
 * строка не пишется.
 */
export async function spinForVisitor(
  viewer: Viewer & { tokenHash: string; ipHash: string },
  rng: Rng = cryptoRng,
): Promise<SpinForVisitorResult> {
  return AppDataSource.transaction(async (em) => {
    if (viewer.customerId) await lockRouletteCustomer(em, viewer.customerId)
    const before = await existingSpin(em, viewer)
    if (before) return before

    // Новые спины с одного IP идут по очереди: подсчёт лимита и вставка — под замком.
    await em.query(`SELECT pg_advisory_xact_lock(hashtext('roulette-ip:' || $1))`, [viewer.ipHash])
    // Параллельный запрос этой же cookie мог закоммитить спин, пока мы ждали замок (R7).
    const afterLock = await existingSpin(em, viewer)
    if (afterLock) return afterLock

    const [{ n }] = (await em.query(
      `SELECT count(*)::int AS n FROM roulette_spins
        WHERE ip_hash = $1 AND created_at > now() - interval '24 hours'`,
      [viewer.ipHash],
    )) as { n: number }[]
    if (n >= ROULETTE_IP_DAILY_LIMIT) return { kind: 'ip_limit' }

    const picked = pickPrize(await loadRoulettePools(em), rng)
    if (!picked) return { kind: 'empty_pools' }

    // ON CONFLICT без цели ловит все уникальные: cookie с другого IP (другой замок IP);
    // аккаунт уже сериализован замком аккаунта.
    const inserted = (await em.query(
      `INSERT INTO roulette_spins
         (visitor_token_hash, customer_id, ip_hash, tier, prize_product_id, reel, win_index, expires_at)
       VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, now() + make_interval(days => $8))
       ON CONFLICT DO NOTHING
       RETURNING id`,
      [
        viewer.tokenHash,
        viewer.customerId,
        viewer.ipHash,
        picked.tier,
        picked.product.id,
        JSON.stringify(picked.reel),
        picked.winIndex,
        ROULETTE_PRIZE_TTL_DAYS,
      ],
    )) as { id: string }[]
    if (inserted.length > 0) {
      return { kind: 'ok', spin: await spinsOf(em).findOneByOrFail({ id: inserted[0].id }) }
    }
    // Гонка: конфликтующая строка уже закоммичена (ON CONFLICT дождался её) — перечитать.
    const raced = await existingSpin(em, viewer)
    if (!raced) throw new Error('roulette: спин не вставился и не найден')
    return raced
  })
}

/** Спин для GET /me: спин аккаунта; иначе спин cookie, если он без аккаунта или спрашивает аноним. */
export async function findViewerSpin(viewer: Viewer): Promise<RouletteSpin | null> {
  const repo = spinsOf(AppDataSource.manager)
  if (viewer.customerId) {
    const own = await repo.findOneBy({ customerId: viewer.customerId })
    if (own) return own
  }
  if (!viewer.tokenHash) return null
  const browser = await repo.findOneBy({ visitorTokenHash: viewer.tokenHash })
  if (!browser) return null
  return browser.customerId === null || viewer.customerId === null ? browser : null
}

/** Только поля карточки из контракта: что бы ни лежало в jsonb, цены, SKU и id не уходят. */
function publicCard(c: RouletteReelCard): RouletteReelCard {
  const card: RouletteReelCard = { slug: c.slug, name: c.name, imageUrl: c.imageUrl, tier: c.tier }
  if (c.collage && c.collage.length > 0) card.collage = [...c.collage]
  return card
}

export async function toSpinView(
  spin: RouletteSpin,
  viewerCustomerId: string | null,
): Promise<RouletteSpinView> {
  const reel = spin.reel.map(publicCard)
  // Те же условия, что у чекаута (findRoulettePrizeForCheckout): опубликован, в наличии,
  // не добавка. softDelete скрывает удалённый товар из findOneBy — он тоже недоступен.
  const product = spin.prizeProductId
    ? await AppDataSource.getRepository(Product).findOneBy({
        id: spin.prizeProductId,
        isPublished: true,
        stockStatus: 'in_stock',
        isAddon: false,
      })
    : null
  return {
    reel,
    winIndex: spin.winIndex,
    prize: reel[spin.winIndex],
    expiresAt: spin.expiresAt.toISOString(),
    claimed: spin.claimedOrderId !== null,
    attachedToAccount: viewerCustomerId !== null && spin.customerId === viewerCustomerId,
    available: product !== null,
  }
}

/**
 * Привязка анонимного спина браузера к аккаунту (вход, регистрация, POST /attach).
 * У аккаунта уже есть спин — он и возвращается, второй не привязывается; истёкший
 * спин не привязывается. Привязки одного аккаунта идут по очереди под замком
 * аккаунта, поэтому уникальный индекс customer_id не срабатывает и внешняя
 * транзакция не ломается. em — только внутри транзакции (замок живёт до её конца).
 * Возвращает спин аккаунта или null.
 */
export async function attachVisitorSpin(
  em: EntityManager,
  tokenHash: string,
  customerId: string,
): Promise<RouletteSpin | null> {
  await lockRouletteCustomer(em, customerId)
  const own = await spinsOf(em).findOneBy({ customerId })
  if (own) return own
  await em.query(
    `UPDATE roulette_spins SET customer_id = $2
      WHERE visitor_token_hash = $1 AND customer_id IS NULL AND expires_at > now()`,
    [tokenHash, customerId],
  )
  return spinsOf(em).findOneBy({ customerId })
}

/**
 * Привязка спина браузера при входе (почта, Telegram) — сразу после startCustomerSession,
 * в своей транзакции, только замок аккаунта (замок IP не нужен). Никогда не бросает:
 * сбой рулетки не должен ломать вход, браузер позже привяжет спин через POST /attach.
 * Не из session.ts: visitor.ts берёт cookieBase() оттуда — импорт замкнулся бы в кольцо.
 */
export async function attachSpinOnLogin(req: Request, customerId: string): Promise<void> {
  try {
    const tokenHash = readVisitorTokenHash(req)
    if (!tokenHash) return
    await AppDataSource.transaction(async (em) => {
      // Вход не ждёт замок аккаунта дольше 3 с: не дождались — ошибка, лог, вход идёт дальше.
      await em.query(`SET LOCAL lock_timeout = '3s'`)
      await attachVisitorSpin(em, tokenHash, customerId)
    })
  } catch (err) {
    console.error('roulette: attach on login failed', err)
  }
}

/**
 * Слияние аккаунтов: у оставшегося аккаунта должен остаться ровно один годный приз.
 * Если спин есть только у удаляемого — он переезжает к оставшемуся. Если у обоих —
 * выживает один: использованный (claimed_order_id — приз уже в заказе) важнее
 * неистёкшего, неистёкший важнее истёкшего, при равенстве — спин оставшегося.
 * Проигравший теряет customer_id (уникальный индекс аккаунта) и гаснет
 * (expires_at — не позже now()); использованный спин не гасится никогда. Хеш cookie
 * не трогаем: браузер сохраняет свой единственный спин и крутить заново не может,
 * а истёкший спин ни к какому аккаунту не привязывается. Замки аккаунтов вызывающий
 * берёт заранее (lockRouletteCustomer обоих, по возрастанию id).
 */
export async function mergeRouletteSpins(
  em: EntityManager,
  keepId: string,
  dropId: string,
): Promise<void> {
  const rows = (await em.query(
    `SELECT id, customer_id, claimed_order_id IS NOT NULL AS claimed, expires_at > now() AS live
       FROM roulette_spins WHERE customer_id IN ($1, $2) FOR UPDATE`,
    [keepId, dropId],
  )) as { id: string; customer_id: string; claimed: boolean; live: boolean }[]
  const keep = rows.find((r) => r.customer_id === keepId)
  const drop = rows.find((r) => r.customer_id === dropId)
  if (!drop) return
  const rank = (r: { claimed: boolean; live: boolean }) => (r.claimed ? 2 : 0) + (r.live ? 1 : 0)
  const dropWins = !keep || rank(drop) > rank(keep)
  const loser = dropWins ? keep : drop
  if (loser) {
    await em.query(
      `UPDATE roulette_spins
          SET customer_id = NULL,
              expires_at = CASE WHEN claimed_order_id IS NULL
                                THEN LEAST(expires_at, now()) ELSE expires_at END
        WHERE id = $1`,
      [loser.id],
    )
  }
  if (dropWins) {
    await em.query('UPDATE roulette_spins SET customer_id = $1 WHERE id = $2', [keepId, drop.id])
  }
}
