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
import { isUniqueViolation } from '../pgErrors.js'
import { cryptoRng, pickPrize, type Rng } from './pick.js'
import { loadRoulettePools } from './pools.js'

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
 * Уже существующий спин для спрашивающего: спин аккаунта; иначе спин cookie —
 * вошедшему он привязывается, если без аккаунта, и запрещён, если чужой.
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
  // null: пока привязывали, спин браузера ушёл другому аккаунту
  return attached ? { kind: 'ok', spin: attached } : { kind: 'browser_used' }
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

    // ON CONFLICT без цели ловит все уникальные: cookie (с другого IP — другой замок)
    // и аккаунт (вошедший крутит в двух браузерах сразу).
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
  // softDelete скрывает удалённый товар из findOneBy — он тоже недоступен
  const product = spin.prizeProductId
    ? await AppDataSource.getRepository(Product).findOneBy({
        id: spin.prizeProductId,
        isPublished: true,
        stockStatus: 'in_stock',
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
 * У аккаунта уже есть спин — он и возвращается, второй не привязывается. Нарушение
 * уникальности (параллельно привязали другой браузер) не ошибка: UPDATE идёт в
 * savepoint, внешняя транзакция остаётся рабочей (R8). Возвращает спин аккаунта или null.
 */
export async function attachVisitorSpin(
  em: EntityManager,
  tokenHash: string,
  customerId: string,
): Promise<RouletteSpin | null> {
  const own = await spinsOf(em).findOneBy({ customerId })
  if (own) return own
  try {
    await em.transaction(async (savepoint) => {
      await savepoint.query(
        `UPDATE roulette_spins SET customer_id = $2
          WHERE visitor_token_hash = $1 AND customer_id IS NULL`,
        [tokenHash, customerId],
      )
    })
  } catch (err) {
    if (!isUniqueViolation(err)) throw err
  }
  return spinsOf(em).findOneBy({ customerId })
}
