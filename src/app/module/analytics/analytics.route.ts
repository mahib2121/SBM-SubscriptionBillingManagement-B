import { Router } from 'express'
import { auth } from '../../middleware/checkAuth'
import { checkTenant } from '../../middleware/checkTenant'
import { checkRole } from '../../middleware/checkRole'
import { validateRequest } from '../../middleware/validateRequest'
import { AnalyticsController } from './analytics.controller'
import { AnalyticsValidation } from './analytics.validation'

const router = Router()
router.use(auth(), checkTenant, checkRole('OWNER', 'ADMIN'))
router.get('/summary', validateRequest({ query: AnalyticsValidation.summary }), AnalyticsController.summary)
router.get('/mrr', validateRequest({ query: AnalyticsValidation.mrr }), AnalyticsController.mrr)
router.get('/churn', validateRequest({ query: AnalyticsValidation.churn }), AnalyticsController.churn)
router.get('/renewals', validateRequest({ query: AnalyticsValidation.renewals }), AnalyticsController.renewals)
export const AnalyticsRoutes = router
