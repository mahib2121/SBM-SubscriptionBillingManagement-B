import { Router } from 'express'
import { auth } from '../../middleware/checkAuth'
import { validateRequest } from '../../middleware/validateRequest'
import { AnalyticsController } from './analytics.controller'
import { AnalyticsValidation } from './analytics.validation'

const router = Router()

export const AnalyticsRoutes = router
