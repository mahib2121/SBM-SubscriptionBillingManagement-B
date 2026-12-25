import { Router } from 'express'
import { auth } from '../../middleware/checkAuth'
import { checkTenant } from '../../middleware/checkTenant'
import { MerchantController } from './merchant.controller'

const router = Router()
router.use(auth(), checkTenant)
router.get('/', MerchantController.get)

export const MerchantRoutes = router
