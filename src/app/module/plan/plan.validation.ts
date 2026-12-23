import { z } from 'zod'

const id = z.string().min(1)
const interval = z.enum(['DAY', 'WEEK', 'MONTH', 'YEAR'])

/**
 * A money amount sent as a number (2500) or a string ("2500.00"). It stays a string here,
 * so no JavaScript arithmetic touches it; the service turns it into a Prisma.Decimal.
 * At most 12 digits before the point and 2 after (column is Decimal(14, 2)).
 */
const moneyAmount = z
  .union([z.string(), z.number()])
  .transform(v => String(v).trim())
  .pipe(z.string().regex(/^\d{1,12}(\.\d{1,2})?$/, 'Must be a non-negative amount with at most 2 decimals'))
const positiveMoney = moneyAmount.refine(v => /[1-9]/.test(v), 'Must be greater than 0')

const name = z.string().trim().min(1).max(200)
const trialDays = z.number().int().min(0).max(365)

export const PlanValidation = {
  create: z.object({
    productId: id,
    name,
    amount: positiveMoney,
    currency: z.string().trim().regex(/^[A-Za-z]{3}$/, 'Must be a 3-letter ISO 4217 code').transform(v => v.toUpperCase()).optional(),
    interval: interval.default('MONTH'),
    intervalCount: z.number().int().min(1).max(12).default(1),
    trialDays: trialDays.default(0),
    setupFee: moneyAmount.default('0'),
  }),
  // productId, currency, interval and intervalCount cannot change: unknown keys are rejected.
  update: z.object({
    name: name.optional(),
    amount: positiveMoney.optional(),
    trialDays: trialDays.optional(),
    setupFee: moneyAmount.optional(),
  }).strict().refine(v => Object.keys(v).length > 0, 'At least one field is required'),
  id: z.object({ id }),
  list: z.object({
    page: z.coerce.number().int().positive().optional(),
    limit: z.coerce.number().int().positive().max(100).optional(),
    search: z.string().trim().max(100).optional(),
    status: z.enum(['active', 'archived']).optional(),
    productId: z.string().min(1).optional(),
    interval: interval.optional(),
  }),
}
