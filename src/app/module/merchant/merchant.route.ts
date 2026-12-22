import { Router } from 'express'
import { auth } from '../../middleware/checkAuth'
import { validateRequest } from '../../middleware/validateRequest'
import { MerchantController } from './merchant.controller'
import { MerchantValidation } from './merchant.validation'

const router = Router()

export const MerchantRoutes = router
