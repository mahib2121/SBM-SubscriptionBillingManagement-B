import { Router } from 'express'
import { auth } from '../../middleware/checkAuth'
import { checkTenant } from '../../middleware/checkTenant'
import { checkRole } from '../../middleware/checkRole'
import { validateRequest } from '../../middleware/validateRequest'
import { SubscriptionController } from './subscription.controller'
import { SubscriptionValidation } from './subscription.validation'

const router = Router()
router.use(auth(), checkTenant)
router.get('/', validateRequest({ query: SubscriptionValidation.list }), SubscriptionController.list)
router.post('/', checkRole('OWNER', 'ADMIN'), validateRequest(SubscriptionValidation.create), SubscriptionController.create)
router.get('/:id', validateRequest({ params: SubscriptionValidation.id }), SubscriptionController.get)
router.post('/:id/cancel', checkRole('OWNER', 'ADMIN'), validateRequest({ params: SubscriptionValidation.id, body: SubscriptionValidation.cancel }), SubscriptionController.cancel)
router.post('/:id/pause', checkRole('OWNER', 'ADMIN'), validateRequest({ params: SubscriptionValidation.id }), SubscriptionController.pause)
router.post('/:id/resume', checkRole('OWNER', 'ADMIN'), validateRequest({ params: SubscriptionValidation.id }), SubscriptionController.resume)
router.post(
  '/:id/change-plan',
  checkRole('OWNER', 'ADMIN'),
  validateRequest({ params: SubscriptionValidation.id, body: SubscriptionValidation.changePlan }),
  SubscriptionController.changePlan,
)
export const SubscriptionRoutes = router
