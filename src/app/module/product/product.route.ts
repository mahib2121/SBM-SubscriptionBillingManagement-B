import { Router } from 'express'
import { auth } from '../../middleware/checkAuth'
import { validateRequest } from '../../middleware/validateRequest'
import { ProductController } from './product.controller'
import { ProductValidation } from './product.validation'

const router = Router()

export const ProductRoutes = router
