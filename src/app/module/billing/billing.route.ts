import { Router } from 'express'
import { auth } from '../../middleware/checkAuth'
import { validateRequest } from '../../middleware/validateRequest'
import { BillingController } from './billing.controller'
import { BillingValidation } from './billing.validation'

const router = Router()

export const BillingRoutes = router
