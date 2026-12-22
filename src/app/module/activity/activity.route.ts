import { Router } from 'express'
import { auth } from '../../middleware/checkAuth'
import { validateRequest } from '../../middleware/validateRequest'
import { ActivityController } from './activity.controller'
import { ActivityValidation } from './activity.validation'

const router = Router()

export const ActivityRoutes = router
