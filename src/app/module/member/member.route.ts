import { Router } from 'express'
import { auth } from '../../middleware/checkAuth'
import { checkRole } from '../../middleware/checkRole'
import { checkTenant } from '../../middleware/checkTenant'
import { validateRequest } from '../../middleware/validateRequest'
import { MemberController } from './member.controller'
import { MemberValidation } from './member.validation'

const router = Router()
router.use(auth(), checkTenant, checkRole('OWNER', 'ADMIN'))
router.get('/', validateRequest({ query: MemberValidation.list }), MemberController.list)
router.post('/', checkRole('OWNER'), validateRequest(MemberValidation.invite), MemberController.invite)
router.patch(
  '/:id',
  checkRole('OWNER'),
  validateRequest({ params: MemberValidation.id, body: MemberValidation.updateRole }),
  MemberController.updateRole,
)
router.delete(
  '/:id',
  checkRole('OWNER'),
  validateRequest({ params: MemberValidation.id }),
  MemberController.remove,
)

export const MemberRoutes = router
