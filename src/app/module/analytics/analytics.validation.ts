import { z } from 'zod'

const currency = z.string().trim().regex(/^[A-Za-z]{3}$/, 'Must be a 3-letter ISO 4217 code').transform(v => v.toUpperCase()).optional()
const months = z.coerce.number().int().min(1).max(24).default(12)

export const AnalyticsValidation = {
  summary: z.object({ currency }),
  mrr: z.object({ currency, months }),
  churn: z.object({ currency, months }),
  renewals: z.object({
    days: z.coerce.number().int().min(1).max(90).default(30),
    page: z.coerce.number().int().positive().optional(),
    limit: z.coerce.number().int().positive().max(100).optional(),
  }),
}
