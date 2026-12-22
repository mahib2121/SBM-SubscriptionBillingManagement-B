import { Router } from 'express'
import { auth } from '../../middleware/checkAuth'
import { validateRequest } from '../../middleware/validateRequest'
import { PaymentController } from './payment.controller'
import { PaymentValidation } from './payment.validation'

const router = Router()

export const PaymentRoutes = router
