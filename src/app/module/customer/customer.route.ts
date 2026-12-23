import { Router } from 'express'
import { auth } from '../../middleware/checkAuth'
import { checkTenant } from '../../middleware/checkTenant'
import { checkRole } from '../../middleware/checkRole'
import { validateRequest } from '../../middleware/validateRequest'
import { CustomerController } from './customer.controller'
import { CustomerValidation } from './customer.validation'

const router = Router()
router.use(auth(), checkTenant)
router.get('/', validateRequest({ query: CustomerValidation.list }), CustomerController.list)
router.post('/', checkRole('OWNER', 'ADMIN'), validateRequest(CustomerValidation.create), CustomerController.create)
router.get('/:id/subscriptions', validateRequest({ params: CustomerValidation.id }), CustomerController.subscriptions)
router.get('/:id', validateRequest({ params: CustomerValidation.id }), CustomerController.get)
router.patch('/:id', checkRole('OWNER', 'ADMIN'), validateRequest({ params: CustomerValidation.id, body: CustomerValidation.update }), CustomerController.update)
export const CustomerRoutes = router
