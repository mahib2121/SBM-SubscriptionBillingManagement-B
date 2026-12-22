import { Router } from 'express'
import { auth } from '../../middleware/checkAuth'
import { validateRequest } from '../../middleware/validateRequest'
import { PlanController } from './plan.controller'
import { PlanValidation } from './plan.validation'

const router = Router()

export const PlanRoutes = router
