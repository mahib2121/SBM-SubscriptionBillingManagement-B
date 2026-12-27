import { Router } from 'express'
import { auth } from '../../middleware/checkAuth'
import { checkRole } from '../../middleware/checkRole'
import { checkTenant } from '../../middleware/checkTenant'
import { validateRequest } from '../../middleware/validateRequest'
import { ActivityController } from './activity.controller'
import { ActivityValidation } from './activity.validation'

const router = Router()
router.use(auth(), checkTenant, checkRole('OWNER', 'ADMIN'))

router.get('/', validateRequest({ query: ActivityValidation.list }), ActivityController.list)

export const ActivityRoutes = router
