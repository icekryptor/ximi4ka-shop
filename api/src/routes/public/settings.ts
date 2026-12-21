import { Router } from 'express'
import { REVIEW_BONUS_COINS } from '@ximi4ka-shop/shared/types/coins'
import { getSettings } from '../../lib/settings.js'
import {
  cloudPaymentsConfigFrom,
  publicCloudPayments,
} from '../../lib/payments/cloudpayments/config.js'
import { publicYandexPay, yandexPayConfigFrom } from '../../lib/payments/yandexPay/config.js'

// Public subset of the settings. Analytics IDs and SEO content must
// round-trip to the browser (for the <script> tags and the /robots.txt /
// /llms.txt routes on the web app). YML shop metadata (name, company, url,
// currency, delivery note) is ALSO public-safe — it describes the shop
// externally and is the same data that appears in the Yandex Market feed.
// Marketing fields (header promo, trust strip, testimonials) are by
// definition meant to render to every visitor, so they're public-safe too.
// Admin-only toggles (Yandex Pay, CloudPayments) stay out of this response; payment
// credentials themselves never live in the DB.
export const publicSettingsRouter: Router = Router()

publicSettingsRouter.get('/', async (_req, res, next) => {
  try {
    const s = await getSettings()
    // Cache-Control set BEFORE res.json() so the header lands on the actual
    // response. (Swapping the order silently drops the header because
    // res.json() flushes headers.)
    res.setHeader('Cache-Control', 'public, max-age=60')
    res.json({
      data: {
        metrikaId: s.metrikaId,
        ga4Id: s.ga4Id,
        robotsTxt: s.robotsTxt,
        llmsTxt: s.llmsTxt,
        yandexWebmasterVerification: s.yandexWebmasterVerification,
        googleSiteVerification: s.googleSiteVerification,
        ymlShopName: s.ymlShopName,
        ymlCompany: s.ymlCompany,
        ymlUrl: s.ymlUrl,
        ymlCurrency: s.ymlCurrency,
        ymlDeliveryNote: s.ymlDeliveryNote,
        headerPromoText: s.headerPromoText,
        trustStripItems: s.trustStripItems,
        testimonials: s.testimonials,
        // Яндекс Пэй для витрины: null — недоступен; Merchant ID — только в боевом
        // режиме. Рубильник и режим сами по-прежнему не отдаются.
        yandexPay: publicYandexPay(yandexPayConfigFrom(s)),
        // CloudPayments для блока ЕАЭС: null — недоступен; наружу — только процент надбавки.
        cloudPayments: publicCloudPayments(cloudPaymentsConfigFrom(s)),
        // Химикоины: null при выключенной программе; наружу — только процент.
        // Новогодняя рулетка: только флаг выдачи новых спинов.
        rouletteEnabled: s.rouletteEnabled,
        // Бонус за отзыв в Яндексе: null, пока выключен он сам или химикоины, либо пуста ссылка.
        reviewBonus:
          s.reviewBonusEnabled && s.coinsEnabled && s.reviewBonusYandexUrl
            ? { yandexUrl: s.reviewBonusYandexUrl, coins: REVIEW_BONUS_COINS }
            : null,
        coins: s.coinsEnabled ? { cashbackPercent: s.coinsCashbackPercent } : null,
      },
    })
  } catch (err) {
    next(err)
  }
})

// Plain-text SEO endpoints. The web app's /robots.txt and /llms.txt route
// handlers proxy through these so crawlers can fetch admin-edited content at
// the site root. text/plain with charset=utf-8 so multi-byte paths in Disallow
// rules and non-ASCII characters in llms.txt render correctly.
publicSettingsRouter.get('/robots.txt', async (_req, res, next) => {
  try {
    const s = await getSettings()
    res.setHeader('Cache-Control', 'public, max-age=60')
    res.type('text/plain; charset=utf-8').send(s.robotsTxt)
  } catch (err) {
    next(err)
  }
})

publicSettingsRouter.get('/llms.txt', async (_req, res, next) => {
  try {
    const s = await getSettings()
    res.setHeader('Cache-Control', 'public, max-age=60')
    res.type('text/plain; charset=utf-8').send(s.llmsTxt)
  } catch (err) {
    next(err)
  }
})
