import { Router } from 'express'
import { auth } from '../../middleware/checkAuth'
import { validateRequest } from '../../middleware/validateRequest'
import { SubscriptionController } from './subscription.controller'
import { SubscriptionValidation } from './subscription.validation'

const router = Router()

export const SubscriptionRoutes = router
