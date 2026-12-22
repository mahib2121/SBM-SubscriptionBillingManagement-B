import { Router } from 'express'
import { auth } from '../../middleware/checkAuth'
import { validateRequest } from '../../middleware/validateRequest'
import { WebhookController } from './webhook.controller'
import { WebhookValidation } from './webhook.validation'

const router = Router()

export const WebhookRoutes = router
