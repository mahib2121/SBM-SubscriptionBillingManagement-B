import cookieParser from 'cookie-parser'
import express, { Router } from 'express'
import { rateLimit } from 'express-rate-limit'
import { auth } from '../app/middleware/checkAuth'
import { checkTenant } from '../app/middleware/checkTenant'
import { validateRequest } from '../app/middleware/validateRequest'
import { LedgerlyAiController } from './ai.controller'
import { AiValidation } from './ai.validation'

const aiLimiter = rateLimit({
  windowMs: 60_000,
  limit: 30,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { success: false, code: 'RATE_LIMITED', message: 'Too many AI requests. Try again in a minute.' },
})

const router = Router()

// Larger body limit only on AI routes so short voice recordings fit comfortably.
// cookieParser() is required here because AI routes mount before the global body/cookie parsers.
router.use(express.json({ limit: '6mb' }), cookieParser(), aiLimiter, auth(), checkTenant)

router.post('/chat', validateRequest(AiValidation.chat), LedgerlyAiController.chat)
router.post('/transcribe', validateRequest(AiValidation.transcribe), LedgerlyAiController.transcribe)

export const LedgerlyAiRoutes = router
