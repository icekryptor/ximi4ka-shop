import { Router } from 'express'
import { createAccountAuthRouter } from './auth.js'
import { createAccountCoinsRouter } from './coins.js'
import { createAccountLinkRouter } from './link.js'
import { createAccountMaterialsRouter } from './materials.js'
import { createAccountProfileRouter } from './profile.js'
import { createAccountReviewBonusRouter } from './reviewBonus.js'
import { createAccountRouletteRouter } from './roulette.js'
import { createAccountSsoRouter } from './sso.js'

export function createAccountRouter(): Router {
  const router = Router()
  router.use('/auth', createAccountAuthRouter())
  // До link: тот вешает requireCustomerAuth на всё, что через него проходит,
  // а /sso/token ходит без cookie.
  router.use('/sso', createAccountSsoRouter())
  router.use(createAccountLinkRouter())
  router.use(createAccountRouletteRouter())
  router.use(createAccountProfileRouter())
  router.use(createAccountMaterialsRouter())
  router.use(createAccountCoinsRouter())
  router.use(createAccountReviewBonusRouter())
  return router
}
