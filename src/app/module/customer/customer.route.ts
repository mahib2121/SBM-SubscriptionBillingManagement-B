import { Router } from 'express'
import { auth } from '../../middleware/checkAuth'
import { validateRequest } from '../../middleware/validateRequest'
import { CustomerController } from './customer.controller'
import { CustomerValidation } from './customer.validation'

const router = Router()

export const CustomerRoutes = router
