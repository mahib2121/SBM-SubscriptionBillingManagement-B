import cookieParser from 'cookie-parser'
import express, { Router } from 'express'
import { rateLimit } from 'express-rate-limit'
import { auth } from '../app/middleware/checkAuth'
import { checkTenant } from '../app/middleware/checkTenant'
import { validateRequest } from '../app/middleware/validateRequest'
import { LedgerlyAiController } from './ai.controller'
import { AiValidation } from './ai.validation'

const publicAiLimiter = rateLimit({
  windowMs: 60_000,
  limit: 15,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { success: false, code: 'RATE_LIMITED', message: 'Too many questions. Please wait a minute and try again.' },
})

const aiLimiter = rateLimit({
  windowMs: 60_000,
  limit: 30,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { success: false, code: 'RATE_LIMITED', message: 'Too many AI requests. Try again in a minute.' },
})

const router = Router()

// Public FAQ assistant: no auth, no tenant, tiny body cap, stricter IP rate limit.
router.post(
  '/public-chat',
  express.json({ limit: '16kb' }),
  publicAiLimiter,
  validateRequest(AiValidation.publicChat),
  LedgerlyAiController.publicChat,
)

// Larger body limit only on authenticated AI routes so short voice recordings fit comfortably.
// cookieParser() is required here because AI routes mount before the global body/cookie parsers.
router.use(express.json({ limit: '6mb' }), cookieParser(), aiLimiter, auth(), checkTenant)

router.post('/chat', validateRequest(AiValidation.chat), LedgerlyAiController.chat)
router.post('/transcribe', validateRequest(AiValidation.transcribe), LedgerlyAiController.transcribe)

export const LedgerlyAiRoutes = router
