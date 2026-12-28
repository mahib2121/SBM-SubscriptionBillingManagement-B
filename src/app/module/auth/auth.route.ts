import { Router } from 'express'
import { auth } from '../../middleware/checkAuth'
import { validateRequest } from '../../middleware/validateRequest'
import { AuthController } from './auth.controller'
import { AuthValidation } from './auth.validation'

const router = Router()

router.post('/register', validateRequest(AuthValidation.register), AuthController.register)
router.post('/login', validateRequest(AuthValidation.login), AuthController.login)
router.get('/me', auth(), AuthController.getMe)
router.post('/refresh-token', validateRequest(AuthValidation.refreshToken), AuthController.refreshToken)
router.post('/logout', AuthController.logout)
router.post("/google", AuthController.googleLogin);

export const AuthRoutes = router
