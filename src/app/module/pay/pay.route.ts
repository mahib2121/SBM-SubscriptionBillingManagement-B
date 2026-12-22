import { Router } from 'express'
import { auth } from '../../middleware/checkAuth'
import { validateRequest } from '../../middleware/validateRequest'
import { PayController } from './pay.controller'
import { PayValidation } from './pay.validation'

const router = Router()

export const PayRoutes = router
