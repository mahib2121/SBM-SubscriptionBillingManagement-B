import { Router } from 'express'
import { auth } from '../../middleware/checkAuth'
import { validateRequest } from '../../middleware/validateRequest'
import { MemberController } from './member.controller'
import { MemberValidation } from './member.validation'

const router = Router()

export const MemberRoutes = router
