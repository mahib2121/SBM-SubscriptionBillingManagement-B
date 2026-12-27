import { z } from 'zod'
export const SubscriptionValidation = {
  create: z.object({ customerId: z.string().min(1), planId: z.string().min(1), startDate: z.coerce.date().optional(), skipTrial: z.boolean().default(false) }),
  id: z.object({ id: z.string().min(1) }),
  list: z.object({ page: z.coerce.number().int().positive().optional(), limit: z.coerce.number().int().positive().max(100).optional(), status: z.enum(['TRIALING','ACTIVE','PAST_DUE','PAUSED','CANCELED','EXPIRED']).optional(), customerId: z.string().optional() }),
  cancel: z.object({ immediately: z.boolean().default(false), reason: z.string().trim().max(500).optional() }),
  changePlan: z.object({ planId: z.string().trim().min(1) }).strict(),
}
