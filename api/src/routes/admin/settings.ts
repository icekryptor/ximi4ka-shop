import { Router } from 'express'
import { z } from 'zod'
import { MAX_PAYMENT_SURCHARGE_PERCENT } from '@ximi4ka-shop/shared/types/payment'
import { AppDataSource } from '../../config/dataSource.js'
import { SiteSettings } from '../../entities/SiteSettings.js'
import { getSettings } from '../../lib/settings.js'
import { requireAdminAuth, requireCsrfToken, requireRole } from '../middleware/requireAdminAuth.js'

// Zod schema for the PATCH body. Every field is optional — the form saves
// all tabs at once, but unchanged fields are simply omitted rather than
// round-tripped, and validation errors on one field shouldn't reject the
// whole payload if the admin didn't touch it.
//
// Nullable fields mirror the entity: empty-string from the form is mapped
// to null client-side so we don't end up with accidental "''" strings in
// columns where "no value" is meaningful.
//
// `url()` is a lightweight sanity check — we don't enforce a specific
// scheme because ymlUrl may reasonably be https-only in prod, but allowing
// any valid URL keeps local/dev workflows easy.
/** Пусто или https-ссылка на yandex.ru (и его поддомены): иначе в кабинет уйдёт чужой адрес. */
export function isYandexHttpsUrlOrEmpty(value: string): boolean {
  if (value === '') return true
  try {
    const url = new URL(value)
    return (
      url.protocol === 'https:' &&
      (url.hostname === 'yandex.ru' || url.hostname.endsWith('.yandex.ru'))
    )
  } catch {
    return false
  }
}

const UpdateSchema = z.object({
  metrikaId: z.string().trim().max(64).nullable().optional(),
  ga4Id: z.string().trim().max(64).nullable().optional(),
  robotsTxt: z.string().max(10000).optional(),
  llmsTxt: z.string().max(10000).optional(),
  yandexWebmasterVerification: z.string().trim().max(64).nullable().optional(),
  googleSiteVerification: z.string().trim().max(64).nullable().optional(),
  ymlShopName: z.string().trim().max(255).nullable().optional(),
  ymlCompany: z.string().trim().max(255).nullable().optional(),
  ymlUrl: z.string().trim().url().max(500).nullable().optional(),
  // Currency is an enum on the DB column too; mirror it here so a wrong
  // string from the form becomes a structured validation_error.
  ymlCurrency: z.enum(['RUB', 'RUR']).optional(),
  // Delivery note is free-form; 2000 chars is generous but bounded so a
  // paste of something enormous doesn't balloon the settings row.
  ymlDeliveryNote: z.string().max(2000).nullable().optional(),
  yandexPayEnabled: z.boolean().optional(),
  yandexPayMode: z.enum(['sandbox', 'production']).optional(),
  cloudpaymentsEnabled: z.boolean().optional(),
  cloudpaymentsMode: z.enum(['test', 'live']).optional(),
  // Надбавка за оплату через CloudPayments, целые проценты; 0 — без надбавки.
  cloudpaymentsSurchargePercent: z
    .number()
    .int()
    .min(0)
    .max(MAX_PAYMENT_SURCHARGE_PERCENT)
    .optional(),
  // Химикоины: рубильник и процент кэшбека от суммы товаров, целые 0–50.
  coinsEnabled: z.boolean().optional(),
  rouletteEnabled: z.boolean().optional(),
  // Бонус за отзыв в Яндексе: рубильник и ссылка на форму отзыва (пустая — блок скрыт).
  reviewBonusEnabled: z.boolean().optional(),
  reviewBonusYandexUrl: z.string().trim().max(500).refine(isYandexHttpsUrlOrEmpty).optional(),
  coinsCashbackPercent: z.number().int().min(0).max(50).optional(),
  // --- Marketing fields (homepage redesign) ---
  // Header promo strip text — null hides the strip in the header. 500 chars
  // is generous; the admin form is a single-line textarea so a paste of
  // unbounded length doesn't blow up the row.
  headerPromoText: z.string().max(500).nullable().optional(),
  // Trust-strip items shown under the header. Cap at 8 so the row stays
  // readable on narrow viewports; `icon` accepts emoji or short glyphs.
  trustStripItems: z
    .array(
      z.object({
        icon: z.string().max(64),
        label: z.string().max(255),
      }),
    )
    .max(8)
    .optional(),
  // Customer testimonials. Optional integer rating 1..5 powers a star row;
  // absent rating means no stars are rendered for that testimonial. Cap of
  // 20 keeps the section paginatable client-side.
  testimonials: z
    .array(
      z.object({
        quote: z.string().max(2000),
        author: z.string().max(255),
        location: z.string().max(255),
        rating: z.number().int().min(1).max(5).optional(),
      }),
    )
    .max(20)
    .optional(),
})

export const adminSettingsRouter: Router = Router()

adminSettingsRouter.use(requireAdminAuth)
adminSettingsRouter.use(requireCsrfToken)
// Настройки: счётчики, robots.txt, YML-фид, оплата — только admin.
adminSettingsRouter.use(requireRole('admin'))

adminSettingsRouter.get('/', async (_req, res, next) => {
  try {
    const settings = await getSettings()
    res.json({ data: settings })
  } catch (err) {
    next(err)
  }
})

adminSettingsRouter.patch('/', async (req, res, next) => {
  try {
    const patch = UpdateSchema.parse(req.body)
    const repo = AppDataSource.getRepository(SiteSettings)
    // Ensure the row exists before update so a patch right after a partial
    // data-restore doesn't silently no-op.
    await getSettings()
    if (Object.keys(patch).length > 0) {
      await repo.update({ id: 'default' }, patch)
    }
    const updated = await getSettings()
    res.json({ data: updated })
  } catch (err) {
    next(err)
  }
})
