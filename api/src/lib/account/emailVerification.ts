import type { EntityManager } from 'typeorm'
import { AppDataSource } from '../../config/dataSource.js'

// Неподтверждённая почта — только у аккаунтов, заведённых галочкой в чекауте
// (миграция AddCustomerEmailVerified). Такой аккаунт видит свои заказы в браузере,
// где его завели, но не получает того, что доказывает владение адресом:
// - гостевые заказы с той же почтой к нему не привязываются (checkout.ts);
// - старые заказы по почте не подтягиваются (claimOrdersByEmail только при входе кодом);
// - нельзя привязать Telegram (иначе вход остался бы у того, кто ввёл чужой адрес);
// - нельзя войти на платформу через ximi4ka ID.
// Вход по коду на этот адрес подтверждает почту и гасит все прежние сессии аккаунта:
// если адрес ввёл чужой человек, его доступ на этом заканчивается.
//
// Колонки может ещё не быть (контейнеры переключаются раньше миграций) — тогда
// ведём себя как до галочки: все почты считаются подтверждёнными.

const UNDEFINED_COLUMN = '42703'

function isMissingColumn(err: unknown): boolean {
  return (err as { code?: string } | null)?.code === UNDEFINED_COLUMN
}

function manager(em?: EntityManager): EntityManager {
  return em ?? AppDataSource.manager
}

export async function isEmailVerified(customerId: string, em?: EntityManager): Promise<boolean> {
  try {
    const rows: Array<{ email_verified: boolean }> = await manager(em).query(
      `SELECT email_verified FROM customers WHERE id = $1`,
      [customerId],
    )
    return rows[0]?.email_verified !== false
  } catch (err) {
    if (isMissingColumn(err)) return true
    throw err
  }
}

// Кто владеет адресом из заказа. columnReady=false — миграции ещё нет: аккаунт из
// чекаута тогда не заводим (вставка оборвала бы транзакцию заказа).
// Вызывать вне транзакции: ошибка «нет колонки» в транзакции её обрывает.
export async function lookupEmailOwner(
  email: string,
): Promise<{ id: string | null; verified: boolean; columnReady: boolean }> {
  try {
    const rows: Array<{ id: string; email_verified: boolean }> = await AppDataSource.query(
      `SELECT id, email_verified FROM customers WHERE email = $1`,
      [email],
    )
    const row = rows[0]
    return { id: row?.id ?? null, verified: row?.email_verified !== false, columnReady: true }
  } catch (err) {
    if (!isMissingColumn(err)) throw err
    const rows: Array<{ id: string }> = await AppDataSource.query(
      `SELECT id FROM customers WHERE email = $1`,
      [email],
    )
    return { id: rows[0]?.id ?? null, verified: true, columnReady: false }
  }
}

// true — почта была неподтверждённой и стала подтверждённой. Вызывать вне транзакции.
export async function markEmailVerified(customerId: string): Promise<boolean> {
  try {
    const rows: Array<{ id: string }> = await AppDataSource.query(
      `UPDATE customers SET email_verified = true
       WHERE id = $1 AND email_verified = false RETURNING id`,
      [customerId],
    )
    return rows.length > 0
  } catch (err) {
    if (isMissingColumn(err)) return false
    throw err
  }
}

export async function revokeAllCustomerSessions(customerId: string): Promise<void> {
  await AppDataSource.query(
    `UPDATE customer_sessions SET revoked_at = now()
     WHERE customer_id = $1 AND revoked_at IS NULL`,
    [customerId],
  )
}

// Новый аккаунт с неподтверждённой почтой. null — адрес уже занят (аккаунт есть).
// Внутри транзакции заказа: без заказа нет и аккаунта.
export async function createUnverifiedCustomer(
  em: EntityManager,
  data: { email: string; name: string | null; phone: string | null },
): Promise<string | null> {
  const rows: Array<{ id: string }> = await em.query(
    `INSERT INTO customers (email, name, phone, email_verified)
     VALUES ($1, $2, $3, false)
     ON CONFLICT DO NOTHING
     RETURNING id`,
    [data.email, data.name, data.phone],
  )
  return rows[0]?.id ?? null
}
