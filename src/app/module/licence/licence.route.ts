import { Router } from 'express'
import { auth } from '../../middleware/checkAuth'
import { validateRequest } from '../../middleware/validateRequest'
import { LicenceController } from './licence.controller'
import { LicenceValidation } from './licence.validation'

const router = Router()

export const LicenceRoutes = router
