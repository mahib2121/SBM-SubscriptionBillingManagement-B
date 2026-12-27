import { Router } from 'express'
import { rateLimit } from 'express-rate-limit'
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

const invitationViewLimiter = rateLimit({
  windowMs: 60_000,
  limit: 60,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { success: false, code: 'RATE_LIMITED', message: 'Too many invitation requests' },
})

const invitationAcceptLimiter = rateLimit({
  windowMs: 60_000,
  limit: 20,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { success: false, code: 'RATE_LIMITED', message: 'Too many invitation accept attempts' },
})

const invitationRouter = Router()
invitationRouter.get(
  '/:token',
  invitationViewLimiter,
  validateRequest({ params: MemberValidation.invitationTokenParam }),
  MemberController.getInvitation,
)
invitationRouter.post(
  '/accept',
  invitationAcceptLimiter,
  auth(),
  validateRequest(MemberValidation.acceptInvitation),
  MemberController.acceptInvitation,
)

export const MemberRoutes = router
export const InvitationRoutes = invitationRouter
