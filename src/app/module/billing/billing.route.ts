import { Router } from 'express'
import { auth } from '../../middleware/checkAuth'
import { checkRole } from '../../middleware/checkRole'
import { checkTenant } from '../../middleware/checkTenant'
import { validateRequest } from '../../middleware/validateRequest'
import { BillingController } from './billing.controller'
import { BillingValidation } from './billing.validation'

const router = Router()
router.use(auth(), checkTenant, checkRole('OWNER', 'ADMIN'))

router.get('/clock', BillingController.getClock)
router.post('/clock', validateRequest(BillingValidation.advanceClock), BillingController.advanceClock)
router.delete('/clock', BillingController.resetClock)
router.post('/run-billing', BillingController.runBilling)

export const SimulationRoutes = router
