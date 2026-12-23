import { Router } from 'express'
import { auth } from '../../middleware/checkAuth'
import { checkTenant } from '../../middleware/checkTenant'
import { checkRole } from '../../middleware/checkRole'
import { validateRequest } from '../../middleware/validateRequest'
import { ProductController } from './product.controller'
import { ProductValidation } from './product.validation'

const router = Router()
router.use(auth(), checkTenant)
router.get('/', validateRequest({ query: ProductValidation.list }), ProductController.list)
router.post('/', checkRole('OWNER', 'ADMIN'), validateRequest(ProductValidation.create), ProductController.create)
router.get('/:id', validateRequest({ params: ProductValidation.id }), ProductController.get)
router.patch('/:id', checkRole('OWNER', 'ADMIN'), validateRequest({ params: ProductValidation.id, body: ProductValidation.update }), ProductController.update)
router.delete('/:id', checkRole('OWNER', 'ADMIN'), validateRequest({ params: ProductValidation.id }), ProductController.archive)
export const ProductRoutes = router
