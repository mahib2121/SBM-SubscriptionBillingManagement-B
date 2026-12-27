import { Router } from 'express'
import { auth } from '../../middleware/checkAuth'
import { checkRole } from '../../middleware/checkRole'
import { checkTenant } from '../../middleware/checkTenant'
import { validateRequest } from '../../middleware/validateRequest'
import { MerchantController } from './merchant.controller'
import { MerchantValidation } from './merchant.validation'

const router = Router()
router.use(auth(), checkTenant)
router.get('/', MerchantController.get)
router.patch('/', checkRole('OWNER'), validateRequest(MerchantValidation.update), MerchantController.update)

const onboardingRouter = Router()
onboardingRouter.post('/', auth(), validateRequest(MerchantValidation.create), MerchantController.create)

export const MerchantRoutes = router
export const MerchantsRoutes = onboardingRouter
