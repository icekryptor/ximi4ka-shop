import 'reflect-metadata'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import {
  ROULETTE_IP_DAILY_LIMIT,
  ROULETTE_REEL_LENGTH,
  ROULETTE_WIN_INDEX,
} from '@ximi4ka-shop/shared/types/roulette'
import { AppDataSource } from '../../config/dataSource.js'
import { Customer } from '../../entities/Customer.js'
import { Product } from '../../entities/Product.js'
import { ProductCategory } from '../../entities/ProductCategory.js'
import { RouletteSpin } from '../../entities/RouletteSpin.js'
import { resetAccountTables } from '../../routes/testUtils.js'
import { resetMaterialTables, seedProduct } from '../materials/testUtils.js'
import { hashVisitorToken, newVisitorToken, rouletteIpHash } from './visitor.js'
import {
  attachVisitorSpin,
  findViewerSpin,
  spinForVisitor,
  toSpinView,
  type SpinForVisitorResult,
} from './visitorSpins.js'

type Ok = Extract<SpinForVisitorResult, { kind: 'ok' }>

const IP = rouletteIpHash('127.0.0.1')
const OTHER_IP = rouletteIpHash('10.0.0.1')

const spins = () => AppDataSource.getRepository(RouletteSpin)
const count = () => spins().count()

/** Посетитель: новый браузер (своя cookie), без входа, с тестового IP. */
function visitor(opts: { customerId?: string | null; ipHash?: string; tokenHash?: string } = {}) {
  return {
    tokenHash: opts.tokenHash ?? hashVisitorToken(newVisitorToken()),
    customerId: opts.customerId ?? null,
    ipHash: opts.ipHash ?? IP,
  }
}

async function seedCustomer(email: string): Promise<Customer> {
  const repo = AppDataSource.getRepository(Customer)
  return repo.save(repo.create({ email }))
}

let reagent: Product
let reagentsCategory: ProductCategory

async function linkReagent(p: Product): Promise<Product> {
  await AppDataSource.query(
    'INSERT INTO product_category_links (product_id, category_id) VALUES ($1, $2)',
    [p.id, reagentsCategory.id],
  )
  return p
}

/** Пулы: один реактив категории reagents (серый пул) — любой спин выдаёт его. */
async function seedPools(): Promise<Product> {
  const categories = AppDataSource.getRepository(ProductCategory)
  reagentsCategory =
    (await categories.findOne({ where: { slug: 'reagents' } })) ??
    (await categories.save(categories.create({ slug: 'reagents', name: 'reagents' })))
  return linkReagent(await seedProduct('sulfat-medi', 100))
}

/** Срок приза вышел минуту назад. */
async function expire(spinId: string): Promise<void> {
  await AppDataSource.query(
    `UPDATE roulette_spins SET expires_at = now() - interval '1 minute' WHERE id = $1`,
    [spinId],
  )
}

/** Ждёт, пока чей-то pg_advisory_xact_lock встанет в очередь за занятым замком. */
async function waitForAdvisoryWaiter(): Promise<void> {
  for (let i = 0; i < 200; i++) {
    const [{ n }] = (await AppDataSource.query(
      `SELECT count(*)::int AS n FROM pg_locks WHERE locktype = 'advisory' AND NOT granted`,
    )) as { n: number }[]
    if (n > 0) return
    await new Promise((r) => setTimeout(r, 10))
  }
  throw new Error('никто не ждёт замок')
}

function expectOk(r: SpinForVisitorResult): RouletteSpin {
  expect(r.kind).toBe('ok')
  return (r as Ok).spin
}

describe('спин посетителя рулетки', () => {
  beforeAll(async () => {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize()
  })
  afterAll(async () => {
    if (AppDataSource.isInitialized) await AppDataSource.destroy()
  })
  beforeEach(async () => {
    // все запросы тестов — с одного IP (R12)
    await AppDataSource.query('TRUNCATE roulette_spins')
    await resetAccountTables()
    await resetMaterialTables()
    reagent = await seedPools()
  })

  it('первый спин: строка с tier, reel из 50, winIndex 44, expires_at = created_at + 7 дней', async () => {
    const v = visitor()
    const spin = expectOk(await spinForVisitor(v))

    expect(spin.visitorTokenHash).toBe(v.tokenHash)
    expect(spin.customerId).toBeNull()
    expect(spin.ipHash).toBe(IP)
    expect(spin.tier).toBe('common')
    expect(spin.prizeProductId).toBe(reagent.id)
    expect(spin.reel).toHaveLength(ROULETTE_REEL_LENGTH)
    expect(spin.winIndex).toBe(ROULETTE_WIN_INDEX)
    expect(spin.reel[ROULETTE_WIN_INDEX]).toEqual({
      slug: 'sulfat-medi',
      name: 'sulfat-medi',
      imageUrl: null,
      tier: 'common',
    })
    expect(spin.claimedOrderId).toBeNull()

    const [row] = await AppDataSource.query(
      `SELECT expires_at = created_at + interval '7 days' AS ttl_ok,
              created_at > now() - interval '1 minute' AS fresh
         FROM roulette_spins WHERE id = $1`,
      [spin.id],
    )
    expect(row).toEqual({ ttl_ok: true, fresh: true })
    expect(spin.expiresAt.getTime() - spin.createdAt.getTime()).toBe(7 * 24 * 60 * 60 * 1000)
  })

  it('приз выбирает переданный rng: пустой зелёный пул заменяется серым, товар — по индексу rng', async () => {
    await linkReagent(await seedProduct('xlorid-natriya', 90))
    // 700 из 1000 → зелёный (600..927); зелёного пула нет → серый; в пуле — последний
    const spin = expectOk(await spinForVisitor(visitor(), (max) => (max === 1000 ? 700 : max - 1)))
    expect(spin.tier).toBe('common')
    expect(spin.reel[ROULETTE_WIN_INDEX].slug).toBe('xlorid-natriya')
  })

  it('повтор с той же cookie — тот же спин, строк 1', async () => {
    const v = visitor()
    const first = expectOk(await spinForVisitor(v))
    const again = expectOk(await spinForVisitor(v))
    expect(again.id).toBe(first.id)
    expect(again.reel).toEqual(first.reel)
    expect(await count()).toBe(1)
  })

  it('параллельные спины одной cookie — одна строка, одинаковый id', async () => {
    const v = visitor()
    const [a, b] = await Promise.all([spinForVisitor(v), spinForVisitor(v)])
    expect(a).toMatchObject({ kind: 'ok' })
    expect(b).toMatchObject({ kind: 'ok' })
    expect((a as Ok).spin.id).toBe((b as Ok).spin.id)
    expect(await count()).toBe(1)
  })

  it('параллельные спины одной cookie при почти исчерпанном лимите IP — оба ok, не 429', async () => {
    for (let i = 0; i < ROULETTE_IP_DAILY_LIMIT - 1; i++) expectOk(await spinForVisitor(visitor()))
    const v = visitor()
    const results = await Promise.all([spinForVisitor(v), spinForVisitor(v), spinForVisitor(v)])
    for (const r of results) expect(r).toMatchObject({ kind: 'ok' })
    expect(new Set(results.map((r) => (r as Ok).spin.id)).size).toBe(1)
    expect(await count()).toBe(ROULETTE_IP_DAILY_LIMIT)
  })

  it('параллельные спины одной cookie с разных IP — одна строка', async () => {
    const tokenHash = hashVisitorToken(newVisitorToken())
    const [a, b] = await Promise.all([
      spinForVisitor(visitor({ tokenHash, ipHash: IP })),
      spinForVisitor(visitor({ tokenHash, ipHash: OTHER_IP })),
    ])
    expect((a as Ok).spin.id).toBe((b as Ok).spin.id)
    expect(await count()).toBe(1)
  })

  it('4-й новый браузер с того же IP за сутки — ip_limit; спины 25 часов назад не считаются', async () => {
    const first = visitor()
    expectOk(await spinForVisitor(first))
    for (let i = 1; i < ROULETTE_IP_DAILY_LIMIT; i++) expectOk(await spinForVisitor(visitor()))
    expect(await count()).toBe(3)

    expect(await spinForVisitor(visitor())).toEqual({ kind: 'ip_limit' })
    expect(await count()).toBe(3)
    // браузер, который уже крутил, свой спин получает и при исчерпанном лимите
    expectOk(await spinForVisitor(first))
    // другой IP лимитом не задет
    expectOk(await spinForVisitor(visitor({ ipHash: OTHER_IP })))

    await AppDataSource.query(
      `UPDATE roulette_spins SET created_at = now() - interval '25 hours' WHERE ip_hash = $1`,
      [IP],
    )
    expectOk(await spinForVisitor(visitor()))
    expect(await count()).toBe(5)
  })

  it('спин 23 часа назад ещё считается в лимите', async () => {
    for (let i = 0; i < ROULETTE_IP_DAILY_LIMIT; i++) expectOk(await spinForVisitor(visitor()))
    await AppDataSource.query(
      `UPDATE roulette_spins SET created_at = now() - interval '23 hours' WHERE ip_hash = $1`,
      [IP],
    )
    expect(await spinForVisitor(visitor())).toEqual({ kind: 'ip_limit' })
  })

  it('вошедший: спин сразу с customer_id; второй браузер того же аккаунта — тот же спин, лимит IP не трогается', async () => {
    const customer = await seedCustomer('a@test.local')
    const own = expectOk(await spinForVisitor(visitor({ customerId: customer.id })))
    expect(own.customerId).toBe(customer.id)

    // добить лимит IP чужими браузерами
    for (let i = 1; i < ROULETTE_IP_DAILY_LIMIT; i++) expectOk(await spinForVisitor(visitor()))
    expect(await count()).toBe(3)

    const second = expectOk(await spinForVisitor(visitor({ customerId: customer.id })))
    expect(second.id).toBe(own.id)
    expect(await count()).toBe(3)
  })

  it('вошедший с анонимным спином этого браузера — спин привязывается к аккаунту', async () => {
    const customer = await seedCustomer('a@test.local')
    const tokenHash = hashVisitorToken(newVisitorToken())
    const anon = expectOk(await spinForVisitor(visitor({ tokenHash })))
    expect(anon.customerId).toBeNull()

    const mine = expectOk(await spinForVisitor(visitor({ tokenHash, customerId: customer.id })))
    expect(mine.id).toBe(anon.id)
    expect(mine.customerId).toBe(customer.id)
    expect(await count()).toBe(1)
  })

  it('вошедший со спином аккаунта и анонимным спином браузера — спин аккаунта, анонимный не трогается', async () => {
    const customer = await seedCustomer('a@test.local')
    const own = expectOk(await spinForVisitor(visitor({ customerId: customer.id })))
    const tokenHash = hashVisitorToken(newVisitorToken())
    const anon = expectOk(await spinForVisitor(visitor({ tokenHash })))

    const r = expectOk(await spinForVisitor(visitor({ tokenHash, customerId: customer.id })))
    expect(r.id).toBe(own.id)
    expect((await spins().findOneByOrFail({ id: anon.id })).customerId).toBeNull()
  })

  it('cookie со спином другого аккаунта у вошедшего — browser_used', async () => {
    const a = await seedCustomer('a@test.local')
    const b = await seedCustomer('b@test.local')
    const tokenHash = hashVisitorToken(newVisitorToken())
    const spinA = expectOk(await spinForVisitor(visitor({ tokenHash, customerId: a.id })))

    expect(await spinForVisitor(visitor({ tokenHash, customerId: b.id }))).toEqual({
      kind: 'browser_used',
    })
    expect(await count()).toBe(1)
    // аноним в том же браузере видит спин браузера (решение плана №3)
    expect(expectOk(await spinForVisitor(visitor({ tokenHash }))).id).toBe(spinA.id)
  })

  it('все пулы пусты — empty_pools, строк нет', async () => {
    await AppDataSource.getRepository(Product).update(reagent.id, { stockStatus: 'out_of_stock' })
    expect(await spinForVisitor(visitor())).toEqual({ kind: 'empty_pools' })
    expect(await count()).toBe(0)
  })

  it('findViewerSpin: спин аккаунта; иначе спин cookie без аккаунта или для анонима', async () => {
    const a = await seedCustomer('a@test.local')
    const b = await seedCustomer('b@test.local')
    const anonToken = hashVisitorToken(newVisitorToken())
    const aToken = hashVisitorToken(newVisitorToken())
    const anon = expectOk(await spinForVisitor(visitor({ tokenHash: anonToken })))
    const spinA = expectOk(await spinForVisitor(visitor({ tokenHash: aToken, customerId: a.id })))

    expect(await findViewerSpin({ tokenHash: null, customerId: null })).toBeNull()
    expect(
      await findViewerSpin({ tokenHash: hashVisitorToken('nobody'), customerId: null }),
    ).toBeNull()
    expect((await findViewerSpin({ tokenHash: anonToken, customerId: null }))?.id).toBe(anon.id)
    // аккаунт A из любого браузера
    expect((await findViewerSpin({ tokenHash: null, customerId: a.id }))?.id).toBe(spinA.id)
    expect((await findViewerSpin({ tokenHash: anonToken, customerId: a.id }))?.id).toBe(spinA.id)
    // B без своего спина: анонимный спин браузера — его кандидат, спин A — нет
    expect((await findViewerSpin({ tokenHash: anonToken, customerId: b.id }))?.id).toBe(anon.id)
    expect(await findViewerSpin({ tokenHash: aToken, customerId: b.id })).toBeNull()
    // аноним в браузере A видит спин браузера
    expect((await findViewerSpin({ tokenHash: aToken, customerId: null }))?.id).toBe(spinA.id)
  })

  it('toSpinView: без цен, SKU и id (в JSON нет priceRub, sku, id товара); available=false у снятого с публикации', async () => {
    await AppDataSource.getRepository(Product).update(reagent.id, { sku: 'SKU-777' })
    const customer = await seedCustomer('a@test.local')
    const spin = expectOk(await spinForVisitor(visitor({ customerId: customer.id })))

    const view = await toSpinView(spin, customer.id)
    expect(view).toEqual({
      reel: spin.reel,
      winIndex: ROULETTE_WIN_INDEX,
      prize: { slug: 'sulfat-medi', name: 'sulfat-medi', imageUrl: null, tier: 'common' },
      expiresAt: spin.expiresAt.toISOString(),
      claimed: false,
      attachedToAccount: true,
      available: true,
    })
    const json = JSON.stringify(view)
    expect(json).not.toContain('priceRub')
    expect(json).not.toContain('"sku"')
    expect(json).not.toContain('SKU-777')
    expect(json).not.toContain(reagent.id)
    expect(json).not.toContain(spin.id)
    expect(json).not.toContain('"id"')

    // смотрит не владелец (аноним в том же браузере) — не привязан к нему
    expect((await toSpinView(spin, null)).attachedToAccount).toBe(false)

    await AppDataSource.getRepository(Product).update(reagent.id, { isPublished: false })
    expect((await toSpinView(spin, customer.id)).available).toBe(false)
    await AppDataSource.getRepository(Product).update(reagent.id, {
      isPublished: true,
      stockStatus: 'out_of_stock',
    })
    expect((await toSpinView(spin, customer.id)).available).toBe(false)
    await AppDataSource.getRepository(Product).update(reagent.id, { stockStatus: 'in_stock' })
    await AppDataSource.getRepository(Product).softDelete(reagent.id)
    expect((await toSpinView(spin, customer.id)).available).toBe(false)
  })

  it('toSpinView: товар приза стал добавкой (isAddon) — available=false, как в чекауте', async () => {
    const customer = await seedCustomer('a@test.local')
    const spin = expectOk(await spinForVisitor(visitor({ customerId: customer.id })))
    expect((await toSpinView(spin, customer.id)).available).toBe(true)

    await AppDataSource.getRepository(Product).update(reagent.id, { isAddon: true })

    expect((await toSpinView(spin, customer.id)).available).toBe(false)
  })

  it('toSpinView: неопубликованный месяц платформы — available=true; наличие и «не допа» проверяются', async () => {
    const customer = await seedCustomer('a@test.local')
    const spin = expectOk(await spinForVisitor(visitor({ customerId: customer.id })))
    const products = AppDataSource.getRepository(Product)
    await products.update(reagent.id, { slug: 'learn-platform-month', isPublished: false })
    expect((await toSpinView(spin, customer.id)).available).toBe(true)

    await products.update(reagent.id, { stockStatus: 'out_of_stock' })
    expect((await toSpinView(spin, customer.id)).available).toBe(false)
    await products.update(reagent.id, { stockStatus: 'in_stock', isAddon: true })
    expect((await toSpinView(spin, customer.id)).available).toBe(false)
    await products.update(reagent.id, { isAddon: false })
    await products.softDelete(reagent.id)
    expect((await toSpinView(spin, customer.id)).available).toBe(false)
  })

  it('toSpinView: лишние поля карточек из jsonb не уходят наружу; claimed по заказу', async () => {
    const spin = expectOk(await spinForVisitor(visitor()))
    const dirty = spin.reel.map((c) => ({ ...c, id: 'leak-id', priceRub: 100, sku: 'X' }))
    await spins().update(spin.id, { reel: dirty })
    const stored = await spins().findOneByOrFail({ id: spin.id })
    stored.claimedOrderId = '00000000-0000-0000-0000-000000000001'

    const view = await toSpinView(stored, null)
    expect(view.claimed).toBe(true)
    expect(view.reel[0]).toEqual({
      slug: 'sulfat-medi',
      name: 'sulfat-medi',
      imageUrl: null,
      tier: view.reel[0].tier,
    })
    const json = JSON.stringify(view)
    expect(json).not.toContain('leak-id')
    expect(json).not.toContain('priceRub')
    expect(json).not.toContain('sku')
  })

  it('toSpinView: коллаж комплекта сохраняется', async () => {
    const spin = expectOk(await spinForVisitor(visitor()))
    const reel = spin.reel.map((c, i) =>
      i === ROULETTE_WIN_INDEX ? { ...c, imageUrl: null, collage: ['/a.png', '/b.png'] } : c,
    )
    await spins().update(spin.id, { reel })
    const view = await toSpinView(await spins().findOneByOrFail({ id: spin.id }), null)
    expect(view.prize.collage).toEqual(['/a.png', '/b.png'])
  })

  it('attachVisitorSpin: анонимный спин привязывается; у аккаунта уже есть — возвращает его, анонимный не трогает', async () => {
    const a = await seedCustomer('a@test.local')
    const b = await seedCustomer('b@test.local')
    const anonToken = hashVisitorToken(newVisitorToken())
    const anon = expectOk(await spinForVisitor(visitor({ tokenHash: anonToken })))

    const attached = await AppDataSource.transaction((em) => attachVisitorSpin(em, anonToken, a.id))
    expect(attached?.id).toBe(anon.id)
    expect(attached?.customerId).toBe(a.id)
    expect((await spins().findOneByOrFail({ id: anon.id })).customerId).toBe(a.id)

    // у B уже есть свой спин: второй анонимный не привязывается
    const ownB = expectOk(await spinForVisitor(visitor({ customerId: b.id })))
    const otherToken = hashVisitorToken(newVisitorToken())
    const other = expectOk(await spinForVisitor(visitor({ tokenHash: otherToken })))
    const kept = await AppDataSource.transaction((em) => attachVisitorSpin(em, otherToken, b.id))
    expect(kept?.id).toBe(ownB.id)
    expect((await spins().findOneByOrFail({ id: other.id })).customerId).toBeNull()

    // спин браузера уже у A — к B (без своего спина) не переходит
    await AppDataSource.query('DELETE FROM roulette_spins WHERE id = $1', [ownB.id])
    expect(
      await AppDataSource.transaction((em) => attachVisitorSpin(em, anonToken, b.id)),
    ).toBeNull()
    expect((await spins().findOneByOrFail({ id: anon.id })).customerId).toBe(a.id)

    // у cookie нет спина — null
    expect(
      await AppDataSource.transaction((em) =>
        attachVisitorSpin(em, hashVisitorToken('nobody'), b.id),
      ),
    ).toBeNull()
  })

  it('attachVisitorSpin: привязки одного аккаунта идут по очереди — второй ждёт замок и получает спин первого', async () => {
    const a = await seedCustomer('a@test.local')
    const t1 = hashVisitorToken(newVisitorToken())
    const t2 = hashVisitorToken(newVisitorToken())
    const s1 = expectOk(await spinForVisitor(visitor({ tokenHash: t1 })))
    const s2 = expectOk(await spinForVisitor(visitor({ tokenHash: t2 })))

    let release!: () => void
    const gate = new Promise<void>((resolve) => (release = resolve))
    let firstAttached!: () => void
    const firstDone = new Promise<void>((resolve) => (firstAttached = resolve))

    // первая транзакция привязала t1 и держит замок аккаунта открытым
    const tx1 = AppDataSource.transaction(async (em) => {
      const r = await attachVisitorSpin(em, t1, a.id)
      firstAttached()
      await gate
      return r
    })
    await firstDone
    let tx2Settled = false
    const tx2 = AppDataSource.transaction(async (em) => {
      const r = await attachVisitorSpin(em, t2, a.id)
      // внешняя транзакция цела: ни одной ошибки уникальности не было
      await em.query('SELECT 1')
      return r
    }).finally(() => (tx2Settled = true))

    await waitForAdvisoryWaiter()
    expect(tx2Settled).toBe(false)
    release()
    const [r1, r2] = await Promise.all([tx1, tx2])

    expect(r1?.id).toBe(s1.id)
    expect(r2?.id).toBe(s1.id)
    expect((await spins().findBy({ customerId: a.id })).map((x) => x.id)).toEqual([s1.id])
    expect((await spins().findOneByOrFail({ id: s2.id })).customerId).toBeNull()
  })

  it('attachVisitorSpin: истёкший анонимный спин не привязывается', async () => {
    const a = await seedCustomer('a@test.local')
    const tokenHash = hashVisitorToken(newVisitorToken())
    const spin = expectOk(await spinForVisitor(visitor({ tokenHash })))
    await expire(spin.id)

    expect(
      await AppDataSource.transaction((em) => attachVisitorSpin(em, tokenHash, a.id)),
    ).toBeNull()
    expect((await spins().findOneByOrFail({ id: spin.id })).customerId).toBeNull()
  })

  it('вошедший, в браузере истёкший анонимный спин — этот спин без привязки, новой строки нет', async () => {
    const a = await seedCustomer('a@test.local')
    const tokenHash = hashVisitorToken(newVisitorToken())
    const spin = expectOk(await spinForVisitor(visitor({ tokenHash })))
    await expire(spin.id)

    const r = expectOk(await spinForVisitor(visitor({ tokenHash, customerId: a.id })))
    expect(r.id).toBe(spin.id)
    expect(r.customerId).toBeNull()
    expect(await count()).toBe(1)
    expect(await findViewerSpin({ tokenHash, customerId: a.id })).toMatchObject({ id: spin.id })
  })

  it('лимит IP почти исчерпан, три новых браузера параллельно — ровно один ok, два ip_limit', async () => {
    for (let i = 0; i < ROULETTE_IP_DAILY_LIMIT - 1; i++) expectOk(await spinForVisitor(visitor()))
    const results = await Promise.all([
      spinForVisitor(visitor()),
      spinForVisitor(visitor()),
      spinForVisitor(visitor()),
    ])
    expect(results.filter((r) => r.kind === 'ok')).toHaveLength(1)
    expect(results.filter((r) => r.kind === 'ip_limit')).toHaveLength(2)
    expect(await count()).toBe(ROULETTE_IP_DAILY_LIMIT)
  })

  it('один аккаунт из двух новых браузеров параллельно (разные IP) — одна строка, один id', async () => {
    const a = await seedCustomer('a@test.local')
    const [r1, r2] = await Promise.all([
      spinForVisitor(visitor({ customerId: a.id, ipHash: IP })),
      spinForVisitor(visitor({ customerId: a.id, ipHash: OTHER_IP })),
    ])
    expect(expectOk(r1).id).toBe(expectOk(r2).id)
    expect(expectOk(r1).customerId).toBe(a.id)
    expect(await count()).toBe(1)
  })
})
