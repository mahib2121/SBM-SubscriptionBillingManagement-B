import { Router } from 'express'
import { auth } from '../../middleware/checkAuth'
import { validateRequest } from '../../middleware/validateRequest'
import { GatewayController } from './gateway.controller'
import { GatewayValidation } from './gateway.validation'

const router = Router()

export const GatewayRoutes = router
