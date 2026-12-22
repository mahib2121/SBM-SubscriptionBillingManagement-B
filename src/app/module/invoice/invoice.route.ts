import { Router } from 'express'
import { auth } from '../../middleware/checkAuth'
import { validateRequest } from '../../middleware/validateRequest'
import { InvoiceController } from './invoice.controller'
import { InvoiceValidation } from './invoice.validation'

const router = Router()

export const InvoiceRoutes = router
